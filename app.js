const LEGACY_STORAGE_KEY = "gradroute-universities";
const THEME_STORAGE_KEY = "gradroute-theme";
const RATING_CATEGORIES = [
  { key: "programFit", label: "Program fit" },
  { key: "location", label: "Location" },
  { key: "tuition", label: "Tuition & fees" },
  { key: "livingCosts", label: "Living costs" },
  { key: "housing", label: "Student housing" },
  { key: "career", label: "Career prospects" },
];

const dialog = document.querySelector("#university-dialog");
const form = document.querySelector("#university-form");
const list = document.querySelector("#university-list");
const emptyState = document.querySelector("#empty-state");
const searchInput = document.querySelector("#search-input");
const sortSelect = document.querySelector("#sort-select");
const ratingsInputs = document.querySelector("#ratings-inputs");
const template = document.querySelector("#university-card-template");
const storageError = document.querySelector("#storage-error");
const secondProgramOption = document.querySelector("#second-program-option");
const addSecondProgramButton = document.querySelector("#add-second-program");
const themeToggle = document.querySelector("#theme-toggle");
const themeToggleLabel = document.querySelector("#theme-toggle-label");
const themeIcon = document.querySelector("#theme-icon");
const universityPhotoInput = document.querySelector("#university-photo-input");
const researchNoteDialog = document.querySelector("#research-note-dialog");
const researchNoteForm = document.querySelector("#research-note-form");
const researchNoteList = document.querySelector("#research-note-list");
const researchNoteEmpty = document.querySelector("#research-note-empty");
const researchNoteCount = document.querySelector("#research-note-count");
const researchNotesError = document.querySelector("#research-notes-error");

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  themeToggle.setAttribute("aria-pressed", String(isDark));
  themeToggleLabel.textContent = isDark ? "Light mode" : "Dark mode";
  themeIcon.textContent = isDark ? "☀" : "☾";
}

try {
  applyTheme(localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light");
} catch (error) {
  console.error("Could not load the saved theme preference.", error);
  applyTheme("light");
}

themeToggle.addEventListener("click", () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
  } catch (error) {
    console.error("Could not save the theme preference.", error);
    window.alert("The theme changed, but this browser could not save your preference.");
  }
});

let universities = [];
let researchNotes = [];
let storageReady = false;
let photoTargetUniversityId = null;

async function apiRequest(url, options) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  if (!response.ok) {
    let message = `Database request failed (${response.status}).`;
    try {
      const body = await response.json();
      if (body.error) message = body.error;
    } catch (error) {
      console.error("Could not read the database error response.", error);
    }
    throw new Error(message);
  }
  if (response.status === 204) return null;
  return response.json();
}

function showStorageError(message) {
  storageError.textContent = message;
  storageError.hidden = false;
}

function showResearchNotesError(message) {
  researchNotesError.textContent = message;
  researchNotesError.hidden = false;
}

function openResearchNoteForm(note) {
  if (!storageReady) {
    showResearchNotesError("The database is not connected yet. Start the app with \"npm start\" and refresh this page.");
    return;
  }
  researchNoteForm.reset();
  document.querySelector("#research-note-id").value = note?.id || "";
  document.querySelector("#research-note-dialog-title").textContent = note ? "Edit research note" : "Add a research note";
  document.querySelector("#research-note-title").value = note?.title || "";
  document.querySelector("#research-note-content").value = note?.content || "";
  researchNoteDialog.showModal();
  document.querySelector("#research-note-title").focus();
}

function renderResearchNote(note) {
  const card = document.createElement("article");
  card.className = "research-note-card";

  const heading = document.createElement("div");
  heading.className = "research-note-heading";
  heading.append(createTextElement("h3", "research-note-title", note.title));

  const actions = document.createElement("div");
  actions.className = "research-note-actions";
  const editButton = createTextElement("button", "icon-button", "✎");
  editButton.type = "button";
  editButton.setAttribute("aria-label", `Edit note: ${note.title}`);
  editButton.addEventListener("click", () => openResearchNoteForm(note));

  const deleteButton = createTextElement("button", "icon-button delete-button", "×");
  deleteButton.type = "button";
  deleteButton.setAttribute("aria-label", `Delete note: ${note.title}`);
  deleteButton.addEventListener("click", async () => {
    if (!window.confirm(`Delete the research note "${note.title}"?`)) return;
    try {
      await apiRequest(`/api/research-notes/${encodeURIComponent(note.id)}`, { method: "DELETE" });
      researchNotes = researchNotes.filter((item) => item.id !== note.id);
      researchNotesError.hidden = true;
      renderResearchNotes();
    } catch (error) {
      console.error("Could not delete the research note.", error);
      showResearchNotesError(`Could not delete this research note. ${error.message}`);
    }
  });
  actions.append(editButton, deleteButton);
  heading.append(actions);

  const content = createTextElement("p", "research-note-content", note.content);
  card.append(heading, content);
  return card;
}

function renderResearchNotes() {
  researchNoteList.replaceChildren(...researchNotes.map(renderResearchNote));
  researchNoteCount.textContent = String(researchNotes.length);
  researchNoteEmpty.hidden = researchNotes.length > 0;
}

document.querySelector("#add-research-note").addEventListener("click", () => openResearchNoteForm());
document.querySelectorAll("[data-close-research-note]").forEach((button) => {
  button.addEventListener("click", () => researchNoteDialog.close());
});

researchNoteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!researchNoteForm.reportValidity()) return;

  const id = document.querySelector("#research-note-id").value.trim();
  const note = {
    title: document.querySelector("#research-note-title").value.trim(),
    content: document.querySelector("#research-note-content").value.trim(),
  };
  try {
    const savedNote = await apiRequest(
      id ? `/api/research-notes/${encodeURIComponent(id)}` : "/api/research-notes",
      { method: id ? "PUT" : "POST", body: JSON.stringify(note) },
    );
    const existingIndex = researchNotes.findIndex((item) => item.id === savedNote.id);
    if (existingIndex >= 0) researchNotes[existingIndex] = savedNote;
    else researchNotes.push(savedNote);
    researchNoteDialog.close();
    researchNotesError.hidden = true;
    renderResearchNotes();
  } catch (error) {
    console.error("Could not save the research note.", error);
    showResearchNotesError(`Could not save this research note. ${error.message}`);
  }
});

function openPhotoPicker(university) {
  photoTargetUniversityId = university.id;
  universityPhotoInput.value = "";
  universityPhotoInput.click();
}

universityPhotoInput.addEventListener("change", async () => {
  const file = universityPhotoInput.files?.[0];
  const universityId = photoTargetUniversityId;
  photoTargetUniversityId = null;
  if (!file || !universityId) return;

  if (file.size > 2 * 1024 * 1024) {
    showStorageError("University photos must be no larger than 2 MB.");
    return;
  }
  if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
    showStorageError("Choose a JPEG, PNG, WebP, or GIF image.");
    return;
  }

  try {
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(reader.result));
      reader.addEventListener("error", () => reject(reader.error || new Error("The photo could not be read.")));
      reader.readAsDataURL(file);
    });
    const data = String(dataUrl).split(",", 2)[1];
    const savedUniversity = await apiRequest(
      `/api/universities/${encodeURIComponent(universityId)}/photo`,
      { method: "POST", body: JSON.stringify({ mime: file.type, data }) },
    );
    const existingIndex = universities.findIndex((item) => item.id === savedUniversity.id);
    if (existingIndex < 0) throw new Error("The university was not found in the shortlist.");
    universities[existingIndex] = savedUniversity;
    storageError.hidden = true;
    render();
  } catch (error) {
    console.error("Could not save the university photo.", error);
    showStorageError(`Could not save this university photo. ${error.message}`);
  }
});

async function initialize() {
  try {
    universities = await apiRequest("/api/universities");
    if (!Array.isArray(universities)) throw new Error("The database returned an invalid university list.");
    researchNotes = await apiRequest("/api/research-notes");
    if (!Array.isArray(researchNotes)) throw new Error("The database returned an invalid research note list.");

    if (universities.length === 0) {
      const saved = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!Array.isArray(parsed)) throw new Error("Existing browser-saved data could not be imported.");
        if (parsed.length > 0) {
          await apiRequest("/api/universities/import", { method: "POST", body: JSON.stringify(parsed) });
          localStorage.removeItem(LEGACY_STORAGE_KEY);
          universities = await apiRequest("/api/universities");
        }
      }
    }

    storageReady = true;
    storageError.hidden = true;
    render();
    renderResearchNotes();
  } catch (error) {
    console.error("Could not initialize the university database.", error);
    showStorageError(`Could not connect to the local database. ${error.message} Start the app with "npm start" and refresh this page.`);
  }
}

function makeRatingInputs() {
  ratingsInputs.replaceChildren();
  for (const category of RATING_CATEGORIES) {
    const label = document.createElement("label");
    label.className = "rating-field";
    label.textContent = category.label;

    const select = document.createElement("select");
    select.name = `rating-${category.key}`;
    select.setAttribute("aria-label", `${category.label} rating`);
    const options = [["", "Not rated"], ["1", "★☆☆☆☆  1"], ["2", "★★☆☆☆  2"], ["3", "★★★☆☆  3"], ["4", "★★★★☆  4"], ["5", "★★★★★  5"]];
    for (const [value, text] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      select.append(option);
    }

    label.append(select);
    ratingsInputs.append(label);
  }
}

function openForm(university) {
  if (!storageReady) {
    showStorageError("The database is not connected yet. Start the app with \"npm start\" and refresh this page.");
    return;
  }
  form.reset();
  document.querySelector("#university-id").value = "";
  document.querySelector("#dialog-title").textContent = "Add a university";
  makeRatingInputs();
  setSecondProgramVisible(false);

  if (university) {
    document.querySelector("#university-id").value = university.id;
    document.querySelector("#dialog-title").textContent = "Edit university";
    document.querySelector("#name-input").value = university.name || "";
    document.querySelector("#city-input").value = university.city || "";
    document.querySelector("#address-input").value = university.address || "";
    const programs = Array.isArray(university.programs) && university.programs.length
      ? university.programs
      : university.program ? [{ name: university.program, modules: "", handbook: "", courseUrl: "", admission: "", summerDeadline: "", winterDeadline: "" }] : [];
    document.querySelector("#program-input").value = programs[0]?.name || "";
    document.querySelector("#modules-input").value = programs[0]?.modules || "";
    document.querySelector("#handbook-input").value = programs[0]?.handbook || "";
    document.querySelector("#course-url-input").value = programs[0]?.courseUrl || "";
    document.querySelector("#admission-input").value = programs[0]?.admission || "";
    document.querySelector("#summer-deadline-input").value = programs[0]?.summerDeadline || "";
    document.querySelector("#winter-deadline-input").value = programs[0]?.winterDeadline || "";
    if (programs[1]) {
      setSecondProgramVisible(true);
      document.querySelector("#second-program-input").value = programs[1].name || "";
      document.querySelector("#second-modules-input").value = programs[1].modules || "";
      document.querySelector("#second-handbook-input").value = programs[1].handbook || "";
      document.querySelector("#second-course-url-input").value = programs[1].courseUrl || "";
      document.querySelector("#second-admission-input").value = programs[1].admission || "";
      document.querySelector("#second-summer-deadline-input").value = programs[1].summerDeadline || "";
      document.querySelector("#second-winter-deadline-input").value = programs[1].winterDeadline || "";
    }
    document.querySelector("#website-input").value = university.website || "";
    document.querySelector("#tuition-input").value = university.tuition || "";
    document.querySelector("#living-input").value = university.living || "";
    document.querySelector("#housing-input").value = university.housing || "";
    document.querySelector("#housing-url-input").value = university.housingUrl || "";
    document.querySelector("#deadline-input").value = university.deadline || "";
    document.querySelector("#pros-input").value = (university.pros || []).join("\n");
    document.querySelector("#cons-input").value = (university.cons || []).join("\n");
    document.querySelector("#notes-input").value = university.notes || "";
    for (const category of RATING_CATEGORIES) {
      const select = form.elements.namedItem(`rating-${category.key}`);
      select.value = university.ratings?.[category.key] ?? "";
    }
  }

  dialog.showModal();
  document.querySelector("#name-input").focus();
}

function getText(id) {
  return document.querySelector(id).value.trim();
}

function splitLines(value) {
  return value.split("\n").map((line) => line.trim()).filter(Boolean);
}

function setSecondProgramVisible(visible) {
  secondProgramOption.hidden = !visible;
  addSecondProgramButton.hidden = visible;
  const secondName = document.querySelector("#second-program-input");
  const secondModules = document.querySelector("#second-modules-input");
  const secondHandbook = document.querySelector("#second-handbook-input");
  const secondCourseUrl = document.querySelector("#second-course-url-input");
  const secondAdmission = document.querySelector("#second-admission-input");
  const secondSummerDeadline = document.querySelector("#second-summer-deadline-input");
  const secondWinterDeadline = document.querySelector("#second-winter-deadline-input");
  if (!visible) {
    secondName.value = "";
    secondModules.value = "";
    secondHandbook.value = "";
    secondCourseUrl.value = "";
    secondAdmission.value = "";
    secondSummerDeadline.value = "";
    secondWinterDeadline.value = "";
  }
  secondName.required = [secondModules, secondHandbook, secondCourseUrl, secondAdmission, secondSummerDeadline, secondWinterDeadline].some((input) => input.value.trim().length > 0);
  document.querySelector("#program-input").required =
    document.querySelector("#modules-input").value.trim().length > 0 ||
    document.querySelector("#handbook-input").value.trim().length > 0 ||
    document.querySelector("#course-url-input").value.trim().length > 0 ||
    document.querySelector("#admission-input").value.trim().length > 0 ||
    document.querySelector("#summer-deadline-input").value.trim().length > 0 ||
    document.querySelector("#winter-deadline-input").value.trim().length > 0;
}

for (const [nameSelector, relatedSelectors] of [
  ["#program-input", ["#modules-input", "#handbook-input", "#course-url-input", "#admission-input", "#summer-deadline-input", "#winter-deadline-input"]],
  ["#second-program-input", ["#second-modules-input", "#second-handbook-input", "#second-course-url-input", "#second-admission-input", "#second-summer-deadline-input", "#second-winter-deadline-input"]],
]) {
  const nameInput = document.querySelector(nameSelector);
  const relatedInputs = relatedSelectors.map((selector) => document.querySelector(selector));
  const updateRequired = () => {
    nameInput.required = relatedInputs.some((input) => input.value.trim().length > 0);
  };
  relatedInputs.forEach((input) => input.addEventListener("input", updateRequired));
  nameInput.addEventListener("input", updateRequired);
}

addSecondProgramButton.addEventListener("click", () => {
  setSecondProgramVisible(true);
  document.querySelector("#second-program-input").focus();
});
document.querySelector("#remove-second-program").addEventListener("click", () => setSecondProgramVisible(false));

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  const id = getText("#university-id");
  const ratings = {};
  for (const category of RATING_CATEGORIES) {
    const value = form.elements.namedItem(`rating-${category.key}`).value;
    if (value) ratings[category.key] = Number(value);
  }
  const programs = [
    {
      name: getText("#program-input"),
      modules: getText("#modules-input"),
      handbook: getText("#handbook-input"),
      courseUrl: getText("#course-url-input"),
      admission: getText("#admission-input"),
      summerDeadline: getText("#summer-deadline-input"),
      winterDeadline: getText("#winter-deadline-input"),
    },
    {
      name: getText("#second-program-input"),
      modules: getText("#second-modules-input"),
      handbook: getText("#second-handbook-input"),
      courseUrl: getText("#second-course-url-input"),
      admission: getText("#second-admission-input"),
      summerDeadline: getText("#second-summer-deadline-input"),
      winterDeadline: getText("#second-winter-deadline-input"),
    },
  ].filter((program) => program.name || program.modules || program.handbook || program.courseUrl || program.admission || program.summerDeadline || program.winterDeadline);
  const university = {
    id: id || (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`),
    name: getText("#name-input"),
    city: getText("#city-input"),
    address: getText("#address-input"),
    program: programs[0]?.name || "",
    programs,
    website: getText("#website-input"),
    tuition: getText("#tuition-input"),
    living: getText("#living-input"),
    housing: getText("#housing-input"),
    housingUrl: getText("#housing-url-input"),
    deadline: getText("#deadline-input"),
    pros: splitLines(getText("#pros-input")),
    cons: splitLines(getText("#cons-input")),
    notes: getText("#notes-input"),
    ratings,
    updatedAt: Date.now(),
  };

  try {
    const savedUniversity = await apiRequest(
      id ? `/api/universities/${encodeURIComponent(id)}` : "/api/universities",
      { method: id ? "PUT" : "POST", body: JSON.stringify(university) },
    );
    const existingIndex = universities.findIndex((item) => item.id === savedUniversity.id);
    if (existingIndex >= 0) universities[existingIndex] = savedUniversity;
    else universities.push(savedUniversity);
    dialog.close();
    storageError.hidden = true;
    render();
  } catch (error) {
    console.error("Could not save the university.", error);
    showStorageError(`Could not save this university. ${error.message}`);
  }
});

function createTextElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function addDetail(container, label, value) {
  if (!value) return;
  const item = document.createElement("div");
  item.className = "detail-item";
  item.append(createTextElement("span", "detail-label", label));
  item.append(createTextElement("span", "detail-value", value));
  container.append(item);
}

function addWebsiteDetail(container, value) {
  if (!value) return;
  const item = document.createElement("div");
  item.className = "detail-item website-detail";
  item.append(createTextElement("span", "detail-label", "Website"));
  const link = document.createElement("a");
  link.className = "detail-value";
  link.href = value;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = value.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  item.append(link);
  container.append(item);
}

function addHousingDetail(container, description, url) {
  if (!description && !url) return;
  const item = document.createElement("div");
  item.className = "detail-item website-detail";
  item.append(createTextElement("span", "detail-label", "Accommodation"));
  if (description) item.append(createTextElement("div", "detail-value", description));
  if (url) {
    const link = document.createElement("a");
    link.className = "detail-value";
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Accommodation / housing link ↗";
    item.append(link);
  }
  container.append(item);
}

function addMapDetail(container, university) {
  const addressIncludesCity = university.address?.toLocaleLowerCase().includes(university.city?.toLocaleLowerCase());
  const location = [university.address, addressIncludesCity ? "" : university.city].filter(Boolean).join(", ");
  const query = [university.name, location].filter(Boolean).join(", ");
  const item = document.createElement("div");
  item.className = "detail-item map-detail";
  item.append(createTextElement("span", "detail-label", "Location"));
  const link = document.createElement("a");
  link.className = "detail-value";
  link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent = "View on Google Maps ↗";
  item.append(link);
  container.append(item);
}

function renderPrograms(container, programs) {
  for (const [index, program] of programs.entries()) {
    const section = document.createElement("section");
    section.className = "program-option-card";
    section.append(createTextElement("h4", "program-name", `Master's option ${index + 1}: ${program.name}`));
    if (program.modules) {
      section.append(createTextElement("p", "program-modules", program.modules));
    }
    if (program.admission) {
      section.append(createTextElement("p", "program-admission", `Admission procedure: ${program.admission}`));
    }
    if (program.summerDeadline || program.winterDeadline) {
      section.append(createTextElement("h5", "program-deadline-title", "Application deadlines"));
      if (program.summerDeadline) {
        section.append(createTextElement("p", "program-deadline", `Summer semester: ${program.summerDeadline}`));
      }
      if (program.winterDeadline) {
        section.append(createTextElement("p", "program-deadline", `Winter semester: ${program.winterDeadline}`));
      }
    }
    if (program.courseUrl) {
      const link = document.createElement("a");
      link.className = "program-course-link";
      link.href = program.courseUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Visit course website ↗";
      section.append(link);
    }
    if (program.handbook) {
      const link = document.createElement("a");
      link.className = "program-handbook";
      link.href = program.handbook;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "View master's handbook ↗";
      section.append(link);
    }
    container.append(section);
  }
}

function addProsCons(container, title, values, className) {
  if (!values.length) return;
  const column = document.createElement("div");
  column.className = className;
  column.append(createTextElement("span", "list-title", title));
  const ul = document.createElement("ul");
  for (const value of values) ul.append(createTextElement("li", "", value));
  column.append(ul);
  container.append(column);
}

function addNotes(container, notes) {
  if (!notes) return;
  const title = createTextElement("span", "notes-title", "Notes & links");
  const content = document.createElement("div");
  content.className = "notes-content";

  const urlPattern = /(https?:\/\/[^\s]+)/g;
  let cursor = 0;
  for (const match of notes.matchAll(urlPattern)) {
    content.append(document.createTextNode(notes.slice(cursor, match.index)));
    const anchor = document.createElement("a");
    anchor.href = match[0];
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.textContent = match[0];
    content.append(anchor);
    cursor = match.index + match[0].length;
  }
  content.append(document.createTextNode(notes.slice(cursor)));
  container.append(title, content);
}

function renderCard(university) {
  const card = template.content.firstElementChild.cloneNode(true);
  const monogram = card.querySelector(".university-monogram");
  const initial = university.name.slice(0, 1).toLocaleUpperCase();
  monogram.textContent = initial;
  monogram.setAttribute("aria-label", `Add or change the photo for ${university.name}`);
  monogram.title = "Right-click or activate to add/change university photo";
  monogram.addEventListener("click", () => openPhotoPicker(university));
  monogram.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    openPhotoPicker(university);
  });
  if (university.photoUrl) {
    const photo = document.createElement("img");
    photo.className = "university-photo";
    photo.alt = "";
    photo.setAttribute("aria-hidden", "true");
    photo.src = university.photoUrl;
    photo.addEventListener("error", () => {
      console.error(`Could not load the saved photo for ${university.name}.`);
      showStorageError(`Could not load the saved photo for ${university.name}.`);
      photo.remove();
      monogram.textContent = initial;
    });
    monogram.append(photo);
  }
  card.querySelector(".university-name").textContent = university.name;
  card.querySelector(".university-location").textContent = university.city || "Location not added";
  const programs = Array.isArray(university.programs) && university.programs.length
    ? university.programs
    : university.program ? [{ name: university.program, modules: "", handbook: "", courseUrl: "", admission: "" }] : [];
  renderPrograms(card.querySelector(".program-list"), programs);

  const detailGrid = card.querySelector(".detail-grid");
  addMapDetail(detailGrid, university);
  addDetail(detailGrid, "Campus address", university.address);
  addWebsiteDetail(detailGrid, university.website);
  addDetail(detailGrid, "Tuition / semester", university.tuition);
  addDetail(detailGrid, "Monthly living costs", university.living);
  addHousingDetail(detailGrid, university.housing, university.housingUrl);
  addDetail(detailGrid, "Application deadline", university.deadline);

  const ratingsDisplay = card.querySelector(".ratings-display");
  const ratings = RATING_CATEGORIES.filter((category) => university.ratings?.[category.key]);
  for (const category of ratings) {
    const chip = document.createElement("span");
    chip.className = "rating-chip";
    chip.append(createTextElement("span", "", category.label));
    const stars = document.createElement("span");
    stars.className = "rating-stars";
    const value = university.ratings[category.key];
    stars.append(document.createTextNode("★".repeat(value)));
    if (value < 5) {
      const emptyStars = document.createElement("span");
      emptyStars.className = "empty-star";
      emptyStars.textContent = "★".repeat(5 - value);
      stars.append(emptyStars);
    }
    chip.append(stars);
    ratingsDisplay.append(chip);
  }

  const allRatings = Object.values(university.ratings || {}).filter((rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5);
  if (allRatings.length) card.querySelector(".overall-rating").textContent = `${(allRatings.reduce((sum, rating) => sum + rating, 0) / allRatings.length).toFixed(1)} / 5`;

  const prosCons = card.querySelector(".pros-cons");
  addProsCons(prosCons, "Pros", university.pros || [], "pros-column");
  addProsCons(prosCons, "Cons", university.cons || [], "cons-column");
  addNotes(card.querySelector(".notes-block"), university.notes);

  card.querySelector(".edit-button").addEventListener("click", () => openForm(university));
  card.querySelector(".delete-button").addEventListener("click", async () => {
    if (!window.confirm(`Remove ${university.name} from your shortlist?`)) return;
    try {
      await apiRequest(`/api/universities/${encodeURIComponent(university.id)}`, { method: "DELETE" });
      universities = universities.filter((item) => item.id !== university.id);
      storageError.hidden = true;
      render();
    } catch (error) {
      console.error("Could not delete the university.", error);
      showStorageError(`Could not delete this university. ${error.message}`);
    }
  });
  return card;
}

function render() {
  const query = searchInput.value.trim().toLocaleLowerCase();
  const filtered = universities.filter((university) => [
    university.name,
    university.city,
    university.address,
    ...(university.programs || []).flatMap((program) => [program.name, program.modules]),
    university.program,
  ].some((value) => value?.toLocaleLowerCase().includes(query)));

  if (sortSelect.value === "name") filtered.sort((a, b) => a.name.localeCompare(b.name));
  if (sortSelect.value === "rating") {
    const average = (item) => {
      const ratings = Object.values(item.ratings || {}).filter((rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5);
      return ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : 0;
    };
    filtered.sort((a, b) => average(b) - average(a) || a.name.localeCompare(b.name));
  }
  if (sortSelect.value === "recent") filtered.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

  list.replaceChildren(...filtered.map(renderCard));
  document.querySelector("#university-count").textContent = String(universities.length);
  emptyState.hidden = !storageReady || universities.length > 0;
  const noResults = universities.length > 0 && filtered.length === 0;
  let noResultsMessage = document.querySelector("#no-results");
  if (noResults && !noResultsMessage) {
    noResultsMessage = createTextElement("p", "empty-state", "No universities match your search. Try another name or city.");
    noResultsMessage.id = "no-results";
    list.after(noResultsMessage);
  } else if (!noResults && noResultsMessage) {
    noResultsMessage.remove();
  }
}

document.querySelectorAll("[data-open-form]").forEach((button) => button.addEventListener("click", () => openForm()));
document.querySelectorAll("[data-close-form]").forEach((button) => button.addEventListener("click", () => dialog.close()));
searchInput.addEventListener("input", render);
sortSelect.addEventListener("change", render);
makeRatingInputs();
render();
initialize();
