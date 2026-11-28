const documentList = document.getElementById("documents");
const documentCount = document.getElementById("document-count");
const dropzone = document.getElementById("dropzone");
const uploadStatus = document.getElementById("upload-status");
const fileInput = document.getElementById("file-input");
const messages = document.getElementById("messages");
const questionForm = document.getElementById("question-form");
const questionInput = document.getElementById("question");
const emptyState = document.getElementById("empty-state");
const conversation = [];
let answerCount = 0;

async function request(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail || `Request failed with status ${response.status}`);
  }
  return response.status === 204 ? null : response.json();
}

async function loadDocuments() {
  const documents = await request("/api/documents");
  documentList.replaceChildren(...documents.map(renderDocument));
  documentCount.textContent = documents.length || "";
  if (!documents.length) documentList.append(element("li", "empty-list", "No documents uploaded yet"));
}

function renderDocument(doc) {
  const item = element("li", "document");
  const body = element("div", "document-body");
  const link = element("a", "document-name", doc.name);
  link.href = `/api/documents/${doc.id}/file`;
  link.target = "_blank";
  link.title = doc.name;
  body.append(link, element("span", "document-meta", `${doc.page_count} ${doc.page_count === 1 ? "page" : "pages"}`));
  if (doc.empty_pages) {
    const warning = element("span", "document-warning");
    warning.append(icon("alert"), `${doc.empty_pages} pages without text, possibly scanned`);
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
    loadDocuments();
  });
  item.append(icon("file"), body, remove);
  return item;
}

async function uploadFiles(files) {
  if (!files.length) return;
  const form = new FormData();
  files.forEach((file) => form.append("files", file));
  showStatus(`Processing ${files.length} ${files.length === 1 ? "file" : "files"}. Large documents can take a few minutes.`);
  dropzone.classList.add("busy");
  try {
    const results = await request("/api/documents", { method: "POST", body: form });
    const errors = results.filter((result) => result.error).map((result) => `${result.name}: ${result.error}`);
    showStatus(errors.join("\n"), true);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    dropzone.classList.remove("busy");
    fileInput.value = "";
    loadDocuments();
  }
}

fileInput.addEventListener("change", () => uploadFiles([...fileInput.files]));

// Allow the drop event to deliver files to the upload area.
dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("dragging");
});

dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragging"));

dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("dragging");
  uploadFiles([...event.dataTransfer.files]);
});

questionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question) return;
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
    const result = await request("/api/chat", {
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
  messages.replaceChildren(emptyState.content.cloneNode(true));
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

function showStatus(text, isError = false) {
  uploadStatus.textContent = text;
  uploadStatus.classList.toggle("error-text", isError && Boolean(text));
}

function setBusy(busy) {
  questionInput.disabled = busy;
  questionForm.querySelector("button").disabled = busy;
}

function resizeInput() {
  questionInput.style.height = "auto";
  questionInput.style.height = `${questionInput.scrollHeight}px`;
}

messages.append(emptyState.content.cloneNode(true));
loadDocuments();
