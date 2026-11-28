const documentList = document.getElementById("documents");
const uploadStatus = document.getElementById("upload-status");
const fileInput = document.getElementById("file-input");
const messages = document.getElementById("messages");
const questionForm = document.getElementById("question-form");
const questionInput = document.getElementById("question");
const history = [];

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
  if (!documents.length) documentList.append(element("li", "muted", "No documents yet"));
}

function renderDocument(doc) {
  const item = element("li", "document");
  const link = element("a", "", doc.name);
  link.href = `/api/documents/${doc.id}/file`;
  link.target = "_blank";
  item.append(link, element("span", "muted", `${doc.page_count} pages`));
  if (doc.empty_pages) {
    item.append(element("span", "warning", `${doc.empty_pages} pages without text, possibly scanned`));
  }
  const remove = element("button", "remove", "×");
  remove.title = "Delete document";
  remove.addEventListener("click", async () => {
    if (!confirm(`Delete ${doc.name}?`)) return;
    await request(`/api/documents/${doc.id}`, { method: "DELETE" });
    loadDocuments();
  });
  item.append(remove);
  return item;
}

fileInput.addEventListener("change", async () => {
  const files = [...fileInput.files];
  if (!files.length) return;
  const form = new FormData();
  files.forEach((file) => form.append("files", file));
  showStatus(`Processing ${files.length} file(s), large documents can take a few minutes...`);
  fileInput.disabled = true;
  try {
    const results = await request("/api/documents", { method: "POST", body: form });
    const errors = results.filter((result) => result.error).map((result) => `${result.name}: ${result.error}`);
    showStatus(errors.join("\n"), true);
  } catch (error) {
    showStatus(error.message, true);
  } finally {
    fileInput.disabled = false;
    fileInput.value = "";
    loadDocuments();
  }
});

questionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question) return;
  messages.querySelector(".empty")?.remove();
  messages.append(element("div", "message user", question));
  const pending = element("div", "message assistant pending", "Searching the documents...");
  messages.append(pending);
  pending.scrollIntoView({ behavior: "smooth" });
  questionInput.value = "";
  setBusy(true);
  try {
    const result = await request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, history }),
    });
    pending.replaceWith(renderAnswer(result, question));
    // Keep successful exchanges for resolving references in follow-up questions.
    history.push({ role: "user", content: question }, { role: "assistant", content: result.answer });
  } catch (error) {
    pending.replaceWith(element("div", "message error", error.message));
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

function renderAnswer(result, asked) {
  const message = element("div", "message assistant");
  const text = element("p");
  for (const part of result.answer.split(/(\[\d+\])/)) {
    const marker = part.match(/^\[(\d+)\]$/);
    text.append(marker ? element("sup", "marker", marker[1]) : part);
  }
  message.append(text);
  if (result.question !== asked) {
    message.append(element("p", "muted", `Searched for: ${result.question}`));
  }
  result.citations.forEach((citation, index) => message.append(renderCitation(citation, index + 1)));
  return message;
}

function renderCitation(citation, number) {
  const card = element("div", "citation");
  const source = element("a", "source", `[${number}] ${citation.document}, page ${citation.page}`);
  // Open the stored PDF at the cited page.
  source.href = `/api/documents/${citation.document_id}/file#page=${citation.page}`;
  source.target = "_blank";
  card.append(source, element("blockquote", "", citation.quote));
  return card;
}

// Use textContent so document names, answers, and quotes render as plain text.
function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function showStatus(text, isError = false) {
  uploadStatus.textContent = text;
  uploadStatus.classList.toggle("error-text", isError);
}

function setBusy(busy) {
  questionInput.disabled = busy;
  questionForm.querySelector("button").disabled = busy;
}

loadDocuments();
