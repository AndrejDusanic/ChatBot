const chat = document.getElementById("chat");
const projectList = document.getElementById("projects");
const projectForm = document.getElementById("project-form");
const projectName = document.getElementById("project-name");
const projectTitle = document.getElementById("project-title");
const projectMeta = document.getElementById("project-meta");
const documentPanel = document.getElementById("document-panel");
const documentList = document.getElementById("documents");
const documentCount = document.getElementById("document-count");
const toggleDocuments = document.getElementById("toggle-documents");
const addDocuments = document.getElementById("add-documents");
const uploadStatus = document.getElementById("upload-status");
const fileInput = document.getElementById("file-input");
const messages = document.getElementById("messages");
const questionForm = document.getElementById("question-form");
const questionInput = document.getElementById("question");
const askState = document.getElementById("ask-state");
const showSidebar = document.getElementById("show-sidebar");
const sortButton = document.getElementById("sort-projects");
const themeToggle = document.getElementById("theme-toggle");
const mobile = matchMedia("(max-width: 768px)");
const SUPPORTED_FILE = /\.(pdf|docx)$/i;
const conversation = [];
let projects = [];
let currentProject = null;
let currentDocuments = [];
let answerCount = 0;
let uploading = false;
let newestFirst = recall("sort") !== "oldest";

async function request(url, options) {
  let response;
  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Could not reach the server. Make sure the app is running and reload the page.");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed with status ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

async function loadProjects(selectId) {
  projects = await request("/api/projects");
  const selected = projects.find((project) => project.id === selectId) || orderedProjects()[0] || null;
  if (selected?.id !== currentProject?.id) {
    await selectProject(selected);
  } else {
    currentProject = selected;
    renderProjects();
  }
}

function renderProjects() {
  projectList.replaceChildren(...orderedProjects().map(renderProject));
  if (!projects.length) projectList.append(element("li", "empty-list", "No projects yet"));
  const order = newestFirst ? "Newest first" : "Oldest first";
  document.getElementById("sort-label").textContent = order;
  sortButton.setAttribute("aria-label", `Sort projects, currently ${order.toLowerCase()}`);
}

// Keep starred projects first, then sort each group by creation order.
function orderedProjects() {
  return [...projects].sort((a, b) => b.starred - a.starred || (newestFirst ? b.id - a.id : a.id - b.id));
}

sortButton.addEventListener("click", () => {
  newestFirst = !newestFirst;
  remember("sort", newestFirst ? "newest" : "oldest");
  renderProjects();
});

function renderProject(project) {
  const item = element("li", "project");
  const open = element("button", "project-button");
  open.type = "button";
  if (project.id === currentProject?.id) open.setAttribute("aria-current", "true");
  const name = element("span", "project-name", project.name);
  name.title = project.name;
  open.append(name, element("span", "project-count", String(project.document_count)));
  open.addEventListener("click", () => {
    if (project.id !== currentProject?.id) selectProject(project);
    if (mobile.matches) setSidebar(false);
  });
  const star = element("button", project.starred ? "icon-button star-button starred" : "icon-button star-button");
  star.type = "button";
  star.setAttribute("aria-pressed", String(Boolean(project.starred)));
  star.setAttribute("aria-label", `${project.starred ? "Unstar" : "Star"} project ${project.name}`);
  star.title = project.starred ? "Unstar and unpin" : "Star and pin to the top";
  star.append(icon("star"));
  star.addEventListener("click", async () => {
    await request(`/api/projects/${project.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ starred: !project.starred }),
    });
    loadProjects(currentProject?.id);
  });
  const remove = element("button", "icon-button");
  remove.type = "button";
  remove.setAttribute("aria-label", `Delete project ${project.name}`);
  remove.title = "Delete project";
  remove.append(icon("trash"));
  remove.addEventListener("click", async () => {
    if (!confirm(`Delete the project "${project.name}" and all of its documents?`)) return;
    await request(`/api/projects/${project.id}`, { method: "DELETE" });
    loadProjects(currentProject?.id === project.id ? null : currentProject?.id);
  });
  item.append(star, open, remove);
  return item;
}

async function selectProject(project) {
  // Clear the previous conversation and load the selected project's documents.
  currentProject = project;
  remember("projectId", project?.id ?? "");
  conversation.length = 0;
  showStatus("");
  closeDocuments();
  renderProjects();
  projectTitle.textContent = project ? project.name : "No project selected";
  await loadDocuments();
}

async function loadDocuments() {
  currentDocuments = currentProject ? await request(`/api/projects/${currentProject.id}/documents`) : [];
  documentList.replaceChildren(...currentDocuments.map(renderDocument));
  if (!currentDocuments.length) documentList.append(element("li", "empty-list", "No documents in this project yet"));
  documentCount.textContent = currentDocuments.length;
  projectMeta.textContent = currentProject ? plural(currentDocuments.length, "document") : "";
  addDocuments.disabled = uploading;
  toggleDocuments.disabled = !currentProject;
  questionInput.disabled = !currentDocuments.length;
  questionInput.placeholder = currentDocuments.length
    ? "Ask a question about this project's documents"
    : "Add a document to start asking questions";
  questionForm.querySelector(".send-button").disabled = questionInput.disabled;
  if (!conversation.length) messages.replaceChildren(emptyView());
}

function renderDocument(doc) {
  const item = element("li", "document");
  const body = element("div", "document-body");
  const link = element("a", "document-name", doc.name);
  link.href = `/api/documents/${doc.id}/file`;
  link.target = "_blank";
  link.title = doc.name;
  body.append(link, element("span", "document-meta", plural(doc.page_count, "page")));
  if (doc.empty_pages) {
    const warning = element("span", "document-warning");
    warning.append(icon("alert"), `${plural(doc.empty_pages, "page")} without text, possibly scanned`);
    body.append(warning);
  }
  const remove = element("button", "icon-button");
  remove.type = "button";
  remove.setAttribute("aria-label", `Delete ${doc.name}`);
  remove.title = "Delete document";
  remove.append(icon("trash"));
  remove.addEventListener("click", async () => {
    if (!confirm(`Delete ${doc.name}?`)) return;
    await request(`/api/documents/${doc.id}`, { method: "DELETE" });
    await loadDocuments();
    loadProjects(currentProject.id);
  });
  item.append(icon("file"), body, remove);
  return item;
}

function emptyView() {
  if (!currentProject) {
    return emptyBlock(
      "Add a document to get started",
      "Upload a PDF or DOCX file and a project is created for it automatically. Projects keep related documents together, and questions are answered only from the selected project.",
    );
  }
  if (!currentDocuments.length) {
    return emptyBlock(
      `Add documents to ${currentProject.name}`,
      "Use the + button below the question box or drop PDF and DOCX files anywhere in the chat.",
    );
  }
  return askState.content.cloneNode(true);
}

function emptyBlock(title, text) {
  const block = element("div", "empty");
  const badge = element("span", "empty-icon");
  badge.append(icon("upload"));
  const button = element("button", "primary-button");
  button.type = "button";
  button.append(icon("plus"), "Add documents");
  button.addEventListener("click", () => fileInput.click());
  block.append(badge, element("h3", "", title), element("p", "", text), button);
  return block;
}

async function createProject(name) {
  const project = await request("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: name.slice(0, 100) }),
  });
  await loadProjects(project.id);
}

projectForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = projectName.value.trim();
  if (!name) return;
  try {
    await createProject(name);
    projectName.value = "";
    if (mobile.matches) setSidebar(false);
  } catch (error) {
    alert(error.message);
  }
});

async function uploadFiles(files) {
  if (!files.length || uploading) return;
  uploading = true;
  addDocuments.disabled = true;
  let createdProject = false;
  let added = 0;
  let status = "";
  let failed = false;
  try {
    // Name a new project after the first supported file when no project is selected.
    if (!currentProject) {
      const first = files.find((file) => SUPPORTED_FILE.test(file.name));
      if (!first) throw new Error("Only PDF and DOCX files are supported.");
      await createProject(first.name.replace(/\.[^.]+$/, ""));
      createdProject = true;
    }
    const form = new FormData();
    files.forEach((file) => form.append("files", file));
    showStatus(`Adding ${plural(files.length, "file")} to ${currentProject.name}. Large documents can take a few minutes.`);
    const results = await request(`/api/projects/${currentProject.id}/documents`, { method: "POST", body: form });
    const errors = results.filter((result) => result.error).map((result) => `${result.name}: ${result.error}`);
    added = results.length - errors.length;
    status = errors.length ? errors.join("\n") : `Added ${plural(added, "document")}.`;
    failed = errors.length > 0;
  } catch (error) {
    status = error.message;
    failed = true;
  } finally {
    uploading = false;
    fileInput.value = "";
    if (createdProject && !added) {
      await request(`/api/projects/${currentProject.id}`, { method: "DELETE" }).catch(() => {});
      await loadProjects(null);
    } else if (currentProject) {
      await loadDocuments();
      await loadProjects(currentProject.id);
    } else {
      addDocuments.disabled = false;
    }
    showStatus(status, failed);
  }
}

addDocuments.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => uploadFiles([...fileInput.files]));

toggleDocuments.addEventListener("click", () => (documentPanel.hidden ? openDocuments() : closeDocuments()));
document.getElementById("close-documents").addEventListener("click", closeDocuments);

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  closeDocuments();
  if (mobile.matches) setSidebar(false);
});

showSidebar.addEventListener("click", () => setSidebar(true));
document.getElementById("hide-sidebar").addEventListener("click", () => setSidebar(false));
document.getElementById("backdrop").addEventListener("click", () => setSidebar(false));

function setSidebar(open) {
  document.body.classList.toggle("sidebar-open", open);
  showSidebar.setAttribute("aria-expanded", String(open));
  if (!mobile.matches) remember("sidebar", open ? "open" : "closed");
}

themeToggle.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  remember("theme", theme);
  applyTheme(theme);
});

// Update the theme and keep the toggle's icon and label in sync.
function applyTheme(theme) {
  const next = theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  document.getElementById("theme-icon").setAttribute("href", theme === "dark" ? "#i-sun" : "#i-moon");
  themeToggle.setAttribute("aria-label", `Switch to ${next} mode`);
  themeToggle.title = `Switch to ${next} mode`;
}

document.addEventListener("click", (event) => {
  if (!documentPanel.hidden && !documentPanel.contains(event.target) && !toggleDocuments.contains(event.target)) {
    closeDocuments();
  }
});

function openDocuments() {
  documentPanel.hidden = false;
  toggleDocuments.setAttribute("aria-expanded", "true");
}

function closeDocuments() {
  documentPanel.hidden = true;
  toggleDocuments.setAttribute("aria-expanded", "false");
}

// Allow the drop event to deliver files to the upload area.
chat.addEventListener("dragover", (event) => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  chat.classList.add("dragging");
});

// Keep the drop highlight while the pointer moves between elements inside the chat.
chat.addEventListener("dragleave", (event) => {
  if (!chat.contains(event.relatedTarget)) chat.classList.remove("dragging");
});

chat.addEventListener("drop", (event) => {
  event.preventDefault();
  chat.classList.remove("dragging");
  uploadFiles([...event.dataTransfer.files]);
});

questionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question || !currentProject) return;
  const projectId = currentProject.id;
  showStatus("");
  messages.querySelector(".empty")?.remove();
  messages.append(element("div", "message user", question));
  const pending = element("div", "message assistant pending");
  const dots = element("span", "dots");
  dots.append(element("i"), element("i"), element("i"));
  pending.append(dots, "Searching the documents...");
  messages.append(pending);
  pending.scrollIntoView({ block: "end" });
  questionInput.value = "";
  resizeInput();
  setBusy(true);
  try {
    const result = await request(`/api/projects/${projectId}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history: conversation }),
    });
    pending.replaceWith(renderAnswer(result, question));
    // Keep successful exchanges for resolving references in follow-up questions.
    conversation.push({ role: "user", content: question }, { role: "assistant", content: result.answer });
  } catch (error) {
    pending.replaceWith(notice("message assistant error", "alert", error.message));
  } finally {
    setBusy(false);
    questionInput.focus();
  }
});

questionInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    questionForm.requestSubmit();
  }
});

questionInput.addEventListener("input", resizeInput);

document.getElementById("new-chat").addEventListener("click", () => {
  conversation.length = 0;
  messages.replaceChildren(emptyView());
  questionInput.focus();
});

function renderAnswer(result, asked) {
  // Show uncited responses as notices.
  if (!result.citations.length) return notice("message assistant", "info", result.answer);
  const id = `answer-${++answerCount}`;
  const message = element("article", "message assistant");
  const text = element("p", "answer-text");
  for (const part of result.answer.split(/(\[\d+\])/)) {
    const number = part.match(/^\[(\d+)\]$/)?.[1];
    if (!number) {
      text.append(part);
      continue;
    }
    const marker = element("a", "marker", number);
    // Scope source links to this answer so citation numbers can repeat across the chat.
    marker.href = `#${id}-source-${number}`;
    marker.setAttribute("aria-label", `Source ${number}`);
    text.append(marker);
  }
  message.append(text);
  if (result.question !== asked) {
    const rewritten = element("p", "rewritten");
    rewritten.append(icon("search"), `Searched for: ${result.question}`);
    message.append(rewritten);
  }
  const sources = element("section", "sources");
  const list = element("ol", "citation-list");
  result.citations.forEach((citation, index) => list.append(renderCitation(citation, index + 1, id)));
  sources.append(element("h4", "", "Sources"), list);
  message.append(sources);
  return message;
}

function renderCitation(citation, number, answerId) {
  const card = element("li", "citation");
  card.id = `${answerId}-source-${number}`;
  const head = element("div", "citation-head");
  const source = element("a", "citation-source");
  // Open the stored PDF at the cited page.
  source.href = `/api/documents/${citation.document_id}/file#page=${citation.page}`;
  source.target = "_blank";
  source.append(`${citation.document}, page ${citation.page}`, icon("external"));
  const verified = element("span", "verified");
  verified.title = "This passage was found word for word on the cited page";
  verified.append(icon("check"), "Verified quote");
  head.append(element("span", "citation-number", String(number)), source, verified);
  card.append(head, element("blockquote", "", citation.quote));
  return card;
}

function notice(className, iconName, text) {
  const node = element("div", `${className} notice`);
  node.append(icon(iconName), element("p", "", text));
  return node;
}

// Use textContent so document names, answers, and quotes render as plain text.
function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Reuse symbols from the inline SVG sprite for decorative icons.
function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

function plural(count, word) {
  return `${count} ${count === 1 ? word : `${word}s`}`;
}

function showStatus(text, isError = false) {
  uploadStatus.textContent = text;
  uploadStatus.classList.toggle("error-text", isError && Boolean(text));
}

function setBusy(busy) {
  questionInput.disabled = busy;
  questionForm.querySelector(".send-button").disabled = busy;
}

function resizeInput() {
  questionInput.style.height = "auto";
  questionInput.style.height = `${questionInput.scrollHeight}px`;
}

// Treat saved preferences as optional when browser storage is unavailable.
function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function recall(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

applyTheme(document.documentElement.dataset.theme || "light");
setSidebar(!mobile.matches && recall("sidebar") !== "closed");
loadDocuments();
loadProjects(Number(recall("projectId")));
