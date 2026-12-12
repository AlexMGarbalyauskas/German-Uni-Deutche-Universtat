const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { randomUUID } = require("node:crypto");

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const DATABASE_PATH = path.join(DATA_DIR, "universities.sqlite");
const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const RATING_KEYS = new Set(["programFit", "location", "tuition", "livingCosts", "housing", "career"]);
const STATIC_FILES = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
]);

fs.mkdirSync(DATA_DIR, { recursive: true });

const database = new DatabaseSync(DATABASE_PATH);
database.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS universities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    program TEXT NOT NULL DEFAULT '',
    programs_json TEXT NOT NULL DEFAULT '[]',
    website TEXT NOT NULL DEFAULT '',
    tuition TEXT NOT NULL DEFAULT '',
    living TEXT NOT NULL DEFAULT '',
    housing TEXT NOT NULL DEFAULT '',
    housing_url TEXT NOT NULL DEFAULT '',
    deadline TEXT NOT NULL DEFAULT '',
    pros_json TEXT NOT NULL DEFAULT '[]',
    cons_json TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    ratings_json TEXT NOT NULL DEFAULT '{}',
    photo_mime TEXT NOT NULL DEFAULT '',
    photo_data BLOB,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS research_notes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);
const universityColumns = new Set(database.prepare("PRAGMA table_info(universities)").all().map((column) => column.name));
if (!universityColumns.has("address")) {
  database.exec("ALTER TABLE universities ADD COLUMN address TEXT NOT NULL DEFAULT ''");
}
if (!universityColumns.has("website")) {
  database.exec("ALTER TABLE universities ADD COLUMN website TEXT NOT NULL DEFAULT ''");
}
if (!universityColumns.has("programs_json")) {
  database.exec("ALTER TABLE universities ADD COLUMN programs_json TEXT NOT NULL DEFAULT '[]'");
}
if (!universityColumns.has("photo_mime")) {
  database.exec("ALTER TABLE universities ADD COLUMN photo_mime TEXT NOT NULL DEFAULT ''");
}
if (!universityColumns.has("photo_data")) {
  database.exec("ALTER TABLE universities ADD COLUMN photo_data BLOB");
}
if (!universityColumns.has("housing_url")) {
  database.exec("ALTER TABLE universities ADD COLUMN housing_url TEXT NOT NULL DEFAULT ''");
}

function sendJson(response, status, value) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

function sendError(response, status, message) {
  sendJson(response, status, { error: message });
}

function readUniversity(row) {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    address: row.address,
    program: row.program,
    programs: row.programs_json && JSON.parse(row.programs_json).length
      ? JSON.parse(row.programs_json)
      : row.program ? [{ name: row.program, modules: "" }] : [],
    website: row.website,
    tuition: row.tuition,
    living: row.living,
    housing: row.housing,
    housingUrl: row.housing_url,
    deadline: row.deadline,
    pros: JSON.parse(row.pros_json),
    cons: JSON.parse(row.cons_json),
    notes: row.notes,
    ratings: JSON.parse(row.ratings_json),
    photoUrl: row.photo_mime ? `/api/universities/${encodeURIComponent(row.id)}/photo` : "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function readResearchNote(row) {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateResearchNote(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "A research note is required.";
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 120) {
    return "Note title is required and must be 120 characters or fewer.";
  }
  if (typeof input.content !== "string" || !input.content.trim() || input.content.length > 5000) {
    return "Note content is required and must be 5000 characters or fewer.";
  }
  return null;
}

function normalizedResearchNote(input, id = randomUUID(), createdAt = Date.now()) {
  const now = Date.now();
  return {
    id,
    title: input.title.trim(),
    content: input.content.trim(),
    createdAt,
    updatedAt: now,
  };
}

function validateUniversity(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "A university object is required.";
  if (typeof input.name !== "string" || !input.name.trim() || input.name.length > 100) return "University name is required and must be 100 characters or fewer.";
  if (input.id !== undefined && (typeof input.id !== "string" || !input.id.trim() || input.id.length > 100)) return "University ID is invalid.";

  const textFields = ["city", "address", "program", "website", "tuition", "living", "housing", "housingUrl", "deadline", "notes"];
  const limits = { city: 80, address: 200, program: 120, website: 2048, tuition: 100, living: 100, housing: 140, housingUrl: 2048, deadline: 80, notes: 1000 };
  for (const field of textFields) {
    if (input[field] !== undefined && (typeof input[field] !== "string" || input[field].length > limits[field])) {
      return `${field} must be text no longer than ${limits[field]} characters.`;
    }
  }

  for (const [field, label] of [["website", "University website"], ["housingUrl", "Accommodation link"]]) {
    if (!input[field]) continue;
    try {
      const link = new URL(input[field]);
      if (!["http:", "https:"].includes(link.protocol) || !link.hostname) return `${label} must be a valid HTTP or HTTPS URL.`;
    } catch {
      return `${label} must be a valid HTTP or HTTPS URL.`;
    }
  }

  for (const field of ["pros", "cons"]) {
    if (input[field] !== undefined && (!Array.isArray(input[field]) || input[field].length > 100 || input[field].some((item) => typeof item !== "string" || item.length > 1000))) {
      return `${field} must be a list of text items.`;
    }
  }

  if (input.programs !== undefined) {
    if (!Array.isArray(input.programs) || input.programs.length > 2) return "A university can have up to two master's program options.";
    for (const program of input.programs) {
      if (!program || typeof program !== "object" || Array.isArray(program)) return "Each master's option must include a program name and module description.";
      if (typeof program.name !== "string" || !program.name.trim() || program.name.length > 120) return "Each master's option needs a name of 120 characters or fewer.";
      if (program.modules !== undefined && (typeof program.modules !== "string" || program.modules.length > 1200)) return "Each course module description must be text no longer than 1200 characters.";
      if (program.handbook !== undefined && (typeof program.handbook !== "string" || program.handbook.length > 2048)) return "Each master's handbook link must be text no longer than 2048 characters.";
      if (program.courseUrl !== undefined && (typeof program.courseUrl !== "string" || program.courseUrl.length > 2048)) return "Each course website link must be text no longer than 2048 characters.";
      if (program.admission !== undefined && (typeof program.admission !== "string" || program.admission.length > 1200)) return "Admission procedure information must be text no longer than 1200 characters.";
      if (program.summerDeadline !== undefined && (typeof program.summerDeadline !== "string" || program.summerDeadline.length > 120)) return "Summer semester deadlines must be text no longer than 120 characters.";
      if (program.winterDeadline !== undefined && (typeof program.winterDeadline !== "string" || program.winterDeadline.length > 120)) return "Winter semester deadlines must be text no longer than 120 characters.";
      for (const [field, label] of [["handbook", "Master's handbook"], ["courseUrl", "Course website"]]) {
        if (!program[field]) continue;
        try {
          const link = new URL(program[field]);
          if (!["http:", "https:"].includes(link.protocol) || !link.hostname) return `${label} link must be a valid HTTP or HTTPS URL.`;
        } catch {
          return `${label} link must be a valid HTTP or HTTPS URL.`;
        }
      }
    }
  }

  if (input.ratings !== undefined) {
    if (!input.ratings || typeof input.ratings !== "object" || Array.isArray(input.ratings)) return "Ratings must be an object.";
    for (const [key, rating] of Object.entries(input.ratings)) {
      if (!RATING_KEYS.has(key) || !Number.isInteger(rating) || rating < 1 || rating > 5) return "Ratings must use supported criteria and values from 1 to 5.";
    }
  }

  return null;
}

function validatePhoto(input) {
  const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  if (!input || typeof input !== "object" || Array.isArray(input)) return "A photo object is required.";
  if (!allowedTypes.has(input.mime) || typeof input.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.data)) {
    return "Choose a valid JPEG, PNG, WebP, or GIF image.";
  }
  const data = Buffer.from(input.data, "base64");
  if (data.length > MAX_PHOTO_BYTES || data.toString("base64") !== input.data) {
    return "University photos must be no larger than 2 MB.";
  }

  const isPng = input.mime === "image/png" && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpeg = input.mime === "image/jpeg" && data[0] === 255 && data[1] === 216 && data[2] === 255;
  const isGif = input.mime === "image/gif" && ["GIF87a", "GIF89a"].includes(data.subarray(0, 6).toString("ascii"));
  const isWebp = input.mime === "image/webp" && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP";
  if (!isPng && !isJpeg && !isGif && !isWebp) return "The selected file does not match its image format.";

  return null;
}

function normalizedUniversity(input) {
  const now = Date.now();
  const programs = Array.isArray(input.programs)
    ? input.programs.map((program) => ({
      name: program.name.trim(),
      modules: (program.modules || "").trim(),
      handbook: (program.handbook || "").trim(),
      courseUrl: (program.courseUrl || "").trim(),
      admission: (program.admission || "").trim(),
      summerDeadline: (program.summerDeadline || "").trim(),
      winterDeadline: (program.winterDeadline || "").trim(),
    }))
    : input.program?.trim() ? [{ name: input.program.trim(), modules: "", handbook: "", courseUrl: "", admission: "", summerDeadline: "", winterDeadline: "" }] : [];
  return {
    id: input.id || randomUUID(),
    name: input.name.trim(),
    city: (input.city || "").trim(),
    address: (input.address || "").trim(),
    program: programs[0]?.name || "",
    programs,
    website: (input.website || "").trim(),
    tuition: (input.tuition || "").trim(),
    living: (input.living || "").trim(),
    housing: (input.housing || "").trim(),
    housingUrl: (input.housingUrl || "").trim(),
    deadline: (input.deadline || "").trim(),
    pros: (input.pros || []).map((item) => item.trim()).filter(Boolean),
    cons: (input.cons || []).map((item) => item.trim()).filter(Boolean),
    notes: (input.notes || "").trim(),
    ratings: input.ratings || {},
    createdAt: Number.isSafeInteger(input.createdAt) && input.createdAt > 0 ? input.createdAt : now,
    updatedAt: Number.isSafeInteger(input.updatedAt) && input.updatedAt > 0 ? input.updatedAt : now,
  };
}

function insertUniversity(university) {
  database.prepare(`
    INSERT INTO universities (
      id, name, city, address, program, programs_json, website, tuition, living, housing, housing_url, deadline,
      pros_json, cons_json, notes, ratings_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    university.id,
    university.name,
    university.city,
    university.address,
    university.program,
    JSON.stringify(university.programs),
    university.website,
    university.tuition,
    university.living,
    university.housing,
    university.housingUrl,
    university.deadline,
    JSON.stringify(university.pros),
    JSON.stringify(university.cons),
    university.notes,
    JSON.stringify(university.ratings),
    university.createdAt,
    university.updatedAt,
  );
}

function updateUniversity(university) {
  return database.prepare(`
    UPDATE universities SET
      name = ?, city = ?, address = ?, program = ?, programs_json = ?, website = ?, tuition = ?, living = ?, housing = ?, housing_url = ?,
      deadline = ?, pros_json = ?, cons_json = ?, notes = ?, ratings_json = ?, updated_at = ?
    WHERE id = ?
  `).run(
    university.name,
    university.city,
    university.address,
    university.program,
    JSON.stringify(university.programs),
    university.website,
    university.tuition,
    university.living,
    university.housing,
    university.housingUrl,
    university.deadline,
    JSON.stringify(university.pros),
    JSON.stringify(university.cons),
    university.notes,
    JSON.stringify(university.ratings),
    Date.now(),
    university.id,
  );
}

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let tooLarge = false;
    request.setEncoding("utf8");
    request.on("data", (chunk) => {
      if (tooLarge) return;
      body += chunk;
      if (Buffer.byteLength(body, "utf8") > MAX_BODY_BYTES) {
        tooLarge = true;
        body = "";
      }
    });
    request.on("end", () => {
      if (tooLarge) {
        reject(Object.assign(new Error("Request body is too large."), { status: 413 }));
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error("Request body must be valid JSON."), { status: 400 }));
      }
    });
    request.on("error", reject);
  });
}

async function handleApi(request, response, pathname) {
  if (pathname === "/api/research-notes" && request.method === "GET") {
    const rows = database.prepare("SELECT * FROM research_notes ORDER BY updated_at DESC, created_at DESC").all();
    sendJson(response, 200, rows.map(readResearchNote));
    return;
  }

  if (pathname === "/api/research-notes" && request.method === "POST") {
    const input = await readRequestBody(request);
    const error = validateResearchNote(input);
    if (error) {
      sendError(response, 400, error);
      return;
    }
    const note = normalizedResearchNote(input);
    database.prepare("INSERT INTO research_notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run(note.id, note.title, note.content, note.createdAt, note.updatedAt);
    sendJson(response, 201, note);
    return;
  }

  const researchNoteMatch = pathname.match(/^\/api\/research-notes\/([^/]+)$/);
  if (researchNoteMatch) {
    let id;
    try {
      id = decodeURIComponent(researchNoteMatch[1]);
    } catch {
      sendError(response, 400, "Research note ID is invalid.");
      return;
    }

    if (request.method === "PUT") {
      const input = await readRequestBody(request);
      const error = validateResearchNote(input);
      if (error) {
        sendError(response, 400, error);
        return;
      }
      const result = database.prepare("UPDATE research_notes SET title = ?, content = ?, updated_at = ? WHERE id = ?")
        .run(input.title.trim(), input.content.trim(), Date.now(), id);
      if (result.changes === 0) {
        sendError(response, 404, "Research note was not found.");
        return;
      }
      sendJson(response, 200, readResearchNote(database.prepare("SELECT * FROM research_notes WHERE id = ?").get(id)));
      return;
    }

    if (request.method === "DELETE") {
      const result = database.prepare("DELETE FROM research_notes WHERE id = ?").run(id);
      if (result.changes === 0) {
        sendError(response, 404, "Research note was not found.");
        return;
      }
      response.writeHead(204);
      response.end();
      return;
    }
  }

  const photoMatch = pathname.match(/^\/api\/universities\/([^/]+)\/photo$/);
  if (photoMatch) {
    let id;
    try {
      id = decodeURIComponent(photoMatch[1]);
    } catch {
      sendError(response, 400, "University ID is invalid.");
      return;
    }

    if (request.method === "GET") {
      const photo = database.prepare("SELECT photo_mime, photo_data FROM universities WHERE id = ?").get(id);
      if (!photo || !photo.photo_data) {
        sendError(response, 404, "University photo was not found.");
        return;
      }
      response.writeHead(200, {
        "Content-Type": photo.photo_mime,
        "Content-Length": photo.photo_data.length,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(photo.photo_data);
      return;
    }

    if (request.method === "POST") {
      const input = await readRequestBody(request);
      const error = validatePhoto(input);
      if (error) {
        sendError(response, 400, error);
        return;
      }
      const result = database.prepare("UPDATE universities SET photo_mime = ?, photo_data = ?, updated_at = ? WHERE id = ?")
        .run(input.mime, Buffer.from(input.data, "base64"), Date.now(), id);
      if (result.changes === 0) {
        sendError(response, 404, "University was not found.");
        return;
      }
      sendJson(response, 200, readUniversity(database.prepare("SELECT * FROM universities WHERE id = ?").get(id)));
      return;
    }
  }

  if (pathname === "/api/universities" && request.method === "GET") {
    const rows = database.prepare("SELECT * FROM universities ORDER BY created_at DESC").all();
    sendJson(response, 200, rows.map(readUniversity));
    return;
  }

  if (pathname === "/api/universities/import" && request.method === "POST") {
    const incoming = await readRequestBody(request);
    if (!Array.isArray(incoming) || incoming.length > 500) {
      sendError(response, 400, "Import must be a list of no more than 500 universities.");
      return;
    }
    if (database.prepare("SELECT COUNT(*) AS count FROM universities").get().count !== 0) {
      sendError(response, 409, "Import is only available when the database is empty.");
      return;
    }
    for (const item of incoming) {
      const error = validateUniversity(item);
      if (error) {
        sendError(response, 400, error);
        return;
      }
    }

    const insertMany = database.transaction((items) => {
      for (const item of items) insertUniversity(normalizedUniversity(item));
    });
    insertMany(incoming);
    sendJson(response, 201, { imported: incoming.length });
    return;
  }

  if (pathname === "/api/universities" && request.method === "POST") {
    const input = await readRequestBody(request);
    const error = validateUniversity(input);
    if (error) {
      sendError(response, 400, error);
      return;
    }
    const university = normalizedUniversity(input);
    try {
      insertUniversity(university);
    } catch (error) {
      if (error.code === "ERR_SQLITE_CONSTRAINT_PRIMARYKEY" || error.code === "ERR_SQLITE_CONSTRAINT_UNIQUE") {
        sendError(response, 409, "A university with this ID already exists.");
        return;
      }
      throw error;
    }
    sendJson(response, 201, university);
    return;
  }

  const match = pathname.match(/^\/api\/universities\/([^/]+)$/);
  if (match) {
    let id;
    try {
      id = decodeURIComponent(match[1]);
    } catch {
      sendError(response, 400, "University ID is invalid.");
      return;
    }

    if (request.method === "PUT") {
      const input = await readRequestBody(request);
      const error = validateUniversity(input);
      if (error) {
        sendError(response, 400, error);
        return;
      }
      const university = normalizedUniversity({ ...input, id });
      if (updateUniversity(university).changes === 0) {
        sendError(response, 404, "University was not found.");
        return;
      }
      sendJson(response, 200, readUniversity(database.prepare("SELECT * FROM universities WHERE id = ?").get(id)));
      return;
    }

    if (request.method === "DELETE") {
      const result = database.prepare("DELETE FROM universities WHERE id = ?").run(id);
      if (result.changes === 0) {
        sendError(response, 404, "University was not found.");
        return;
      }
      response.writeHead(204);
      response.end();
      return;
    }
  }

  sendError(response, 404, "API endpoint was not found.");
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    try {
      await handleApi(request, response, url.pathname);
    } catch (error) {
      console.error("Database request failed:", error);
      if (!response.headersSent) sendError(response, error.status || 500, error.status ? error.message : "The database request failed.");
      else response.destroy(error);
    }
    return;
  }

  if (request.method !== "GET" || !STATIC_FILES.has(url.pathname)) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
    return;
  }

  const [filename, contentType] = STATIC_FILES.get(url.pathname);
  fs.readFile(path.join(ROOT, filename), (error, content) => {
    if (error) {
      console.error(`Could not read ${filename}:`, error);
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Could not load the application.");
      return;
    }
    response.writeHead(200, { "Content-Type": contentType, "Cache-Control": "no-store" });
    response.end(content);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Gradroute is running at http://${HOST}:${PORT}`);
  console.log(`SQLite database: ${DATABASE_PATH}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    database.close();
    server.close(() => process.exit(0));
  });
}
