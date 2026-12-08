// ===== Settings: change API_BASE after you deploy the backend =====
const API_BASE = "https://banglore-house-price-prediction-gamma.vercel.app/predict";   // no "/" at the end
const REQUEST_TIMEOUT_MS = 60000;           // a sleeping server can be slow
const ALLOW_UNKNOWN_LOCATION = false;       // true = send any typed place to the API
const MIN_SQFT_PER_BEDROOM = 300;           // only used for a soft warning

// Same limits as the Pydantic model (BangaloreHouse)
const LIMITS = {
  area: { min: 277, max: 20000 },           // above min and below max
  bhk: { min: 1, max: 9 },
  bath: { min: 0, max: 9 }
};
const FIELD_NAMES = ["location", "area_sqft", "bhk", "bath"];
const FIELD_LABELS = { location: "Location", area_sqft: "Area", bhk: "Bedrooms", bath: "Bathrooms" };

const form = document.getElementById("homeForm");
const estimateBtn = document.getElementById("estimateBtn");
const apiStatus = document.getElementById("apiStatus");
const locationList = document.getElementById("locationList");
const locationHint = document.getElementById("locationHint");
const sizeWarn = document.getElementById("sizeWarn");
const planSvg = document.getElementById("planSvg");
const planCaption = document.getElementById("planCaption");
const resultBox = document.getElementById("result");
const resultLabel = document.getElementById("resultLabel");
const priceEl = document.getElementById("price");
const priceSub = document.getElementById("priceSub");

const locationMap = new Map();   // "whitefield" -> "Whitefield" (the name the model knows)
let locationsLoaded = false;
let requestId = 0;               // every new request or edit gets a new number; old replies are ignored

// ----- Talking to the API -----
async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  const body = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, body };
}

function setStatus(state, text) {
  apiStatus.dataset.state = state;
  apiStatus.textContent = text;
}

async function checkHealth() {
  try {
    const { ok, status } = await request("/health");
    if (!ok) throw new Error(`Status ${status}`);
    setStatus("online", "API online");
  } catch (error) {
    console.error("Health check failed:", error);
    setStatus("offline", "API unreachable");
  }
}

async function loadLocations() {
  try {
    const { ok, status, body } = await request("/locations");
    if (!ok) throw new Error(`Status ${status}`);
    const names = Array.isArray(body?.locations) ? body.locations.filter((n) => typeof n === "string" && n.trim()) : [];
    if (!names.length) throw new Error("The location list is empty");

    const fragment = document.createDocumentFragment();
    for (const name of names) {
      const option = document.createElement("option");
      option.value = name;
      fragment.append(option);
      locationMap.set(name.trim().toLowerCase(), name);
    }
    locationList.replaceChildren(fragment);
    locationsLoaded = true;
    locationHint.textContent = "Choose from the suggestions. The model only knows these places.";
  } catch (error) {
    console.error("Could not load locations:", error);
    locationsLoaded = false;
    locationHint.textContent = "The location list could not be loaded. Type a Bengaluru neighbourhood name.";
  }
}

// ----- Reading and checking the form -----
function parseNumber(raw) {
  const text = String(raw).trim();
  return text === "" ? NaN : Number(text);   // an empty box must not become 0
}
const isWhole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

function readForm() {
  return {
    locationRaw: form.elements.location.value,
    area: parseNumber(form.elements.area_sqft.value),
    bhk: parseNumber(form.elements.bhk.value),
    bath: parseNumber(form.elements.bath.value)
  };
}

function resolveLocation(raw) {
  const text = raw.trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (!locationsLoaded) return text;
  return locationMap.get(text.toLowerCase()) ?? (ALLOW_UNKNOWN_LOCATION ? text : null);
}

function validate(v) {
  const errors = {};
  const location = resolveLocation(v.locationRaw);
  if (!v.locationRaw.trim()) errors.location = "Enter a location.";
  else if (!location) errors.location = "Choose a location from the suggestions. The model only knows those places.";

  if (!(v.area > LIMITS.area.min && v.area < LIMITS.area.max)) {
    errors.area_sqft = `Enter an area above ${LIMITS.area.min} and below ${LIMITS.area.max.toLocaleString("en-IN")} sq ft.`;
  }
  if (!isWhole(v.bhk, LIMITS.bhk.min, LIMITS.bhk.max)) errors.bhk = `Enter a whole number from ${LIMITS.bhk.min} to ${LIMITS.bhk.max}.`;
  if (!isWhole(v.bath, LIMITS.bath.min, LIMITS.bath.max)) errors.bath = `Enter a whole number from ${LIMITS.bath.min} to ${LIMITS.bath.max}.`;
  return { errors, location };
}

function showErrors(errors) {
  FIELD_NAMES.forEach((name) => {
    form.querySelector(`[data-for="${name}"]`).textContent = errors[name] || "";
    form.elements[name].setAttribute("aria-invalid", Boolean(errors[name]));
  });
}

function clearError(name) {
  const note = form.querySelector(`[data-for="${name}"]`);
  if (note) note.textContent = "";
  if (form.elements[name]) form.elements[name].removeAttribute("aria-invalid");
}

function updateSizeWarning() {
  const { area, bhk } = readForm();
  const tooSmall = area > 0 && isWhole(bhk, 1, 9) && area / bhk < MIN_SQFT_PER_BEDROOM;
  sizeWarn.textContent = tooSmall ? `That is under ${MIN_SQFT_PER_BEDROOM} sq ft per bedroom. The estimate may be unreliable.` : "";
}

// ----- Floor plan sketch: redrawn from the inputs -----
const SVG_NS = "http://www.w3.org/2000/svg";
const INK = "#17231d";
const lastPlan = { bhk: 2, bath: 2, area: NaN };

function svgEl(name, attrs, text) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function room(x, y, w, h, fill, label, size) {
  planSvg.append(svgEl("rect", { x, y, width: w, height: h, fill, stroke: INK, "stroke-width": 1.5 }));
  if (label && w >= 34 && h >= 20) {
    planSvg.append(svgEl("text", { x: x + w / 2, y: y + h / 2, "text-anchor": "middle", "dominant-baseline": "central", "font-size": size, fill: INK }, label));
  }
}

// Fill a rectangle with `total` rooms in rows of at most `maxCols`; a short last row stretches to fit
function roomGrid(x, y, w, h, total, maxCols, fill, label, size) {
  const cols = Math.min(maxCols, total);
  const rows = Math.ceil(total / cols);
  for (let r = 0; r < rows; r++) {
    const n = r < rows - 1 ? cols : total - cols * (rows - 1);
    for (let c = 0; c < n; c++) room(x + (c * w) / n, y + (r * h) / rows, w / n, h / rows, fill, label, size);
  }
}

function drawPlan() {
  const { bhk, bath, area } = lastPlan;
  const scale = Number.isFinite(area) && area > 0 ? clamp(0.62 + 0.38 * Math.log(area / 300) / Math.log(4000 / 300), 0.62, 1) : 0.82;
  const W = 340 * scale, H = 220 * scale;
  const x0 = (420 - W) / 2, y0 = 18 + (220 - H) / 2;
  const leftW = W * 0.4, rightW = W - leftW;
  const bathH = bath > 0 ? Math.ceil(bath / 5) * 26 * scale : 0;

  planSvg.replaceChildren();
  room(x0, y0, leftW, H * 0.6, "#fff1cc", "Living", 13);
  room(x0, y0 + H * 0.6, leftW, H * 0.4, "#dfeadf", "Kitchen", 12);
  roomGrid(x0 + leftW, y0, rightW, H - bathH, bhk, 3, "#f3f6ef", "Bed", 12);
  if (bath > 0) roomGrid(x0 + leftW, y0 + H - bathH, rightW, bathH, bath, 5, "#d6e4ea", "Bath", 10);
  planSvg.append(svgEl("rect", { x: x0, y: y0, width: W, height: H, fill: "none", stroke: INK, "stroke-width": 4 }));

  if (Number.isFinite(area) && area > 0) {
    const y = y0 + H + 18;
    planSvg.append(svgEl("path", { d: `M${x0} ${y}H${x0 + W}M${x0} ${y - 6}V${y + 6}M${x0 + W} ${y - 6}V${y + 6}`, stroke: "#e3a21a", "stroke-width": 2.5, fill: "none" }));
    planSvg.append(svgEl("text", { x: 210, y: y + 22, "text-anchor": "middle", "font-size": 14, "font-weight": 600, fill: INK },
      `${area.toLocaleString("en-IN", { maximumFractionDigits: 1 })} sq ft`));
  }
  planCaption.textContent = `${plural(bhk, "bedroom")} and ${plural(bath, "bathroom")}. A sketch of your inputs, not a real floor plan.`;
}

function refreshPlan() {
  const v = readForm();
  // While someone is typing, an unfinished value keeps the last good drawing
  if (isWhole(v.bhk, LIMITS.bhk.min, LIMITS.bhk.max)) lastPlan.bhk = v.bhk;
  if (isWhole(v.bath, LIMITS.bath.min, LIMITS.bath.max)) lastPlan.bath = v.bath;
  lastPlan.area = v.area > 0 ? v.area : NaN;
  drawPlan();
}

// ----- Result area -----
function showResult(state, { label = "Estimated price", price = "—", sub = "" } = {}) {
  resultBox.dataset.state = state;
  resultLabel.textContent = label;
  priceEl.textContent = price;
  priceSub.textContent = sub;
}

function resetResult() {
  showResult("empty", { sub: "Fill in the form, then select Estimate price." });
}

function readPrice(body) {
  if (typeof body?.price_lakh === "number") return body.price_lakh;
  if (typeof body?.Price === "string") return parseFloat(body.Price);   // old format, such as "85.3 lac"
  return NaN;
}

function describePrice(lakh, area, location) {
  const crore = lakh >= 100;
  const main = crore ? `₹ ${(lakh / 100).toFixed(2)} crore` : `₹ ${lakh.toFixed(1)} lakh`;
  const perSqft = Math.round((lakh * 100000) / area).toLocaleString("en-IN");
  const areaText = area.toLocaleString("en-IN", { maximumFractionDigits: 1 });
  const total = crore ? `${lakh.toFixed(1)} lakh in total. ` : "";
  return { main, sub: `${total}That is about ₹ ${perSqft} per sq ft for ${areaText} sq ft in ${location}.` };
}

function errorMessage(status, body) {
  if (status === 422 && Array.isArray(body?.detail)) {
    return body.detail.map((item) => `${FIELD_LABELS[item.loc?.at(-1)] || item.loc?.at(-1)}: ${item.msg}`).join(". ");
  }
  if (status >= 500) return "The server could not estimate this price. Check the backend terminal or logs.";
  return `The request failed with status ${status}. Check the API address and route.`;
}

// ----- Submit -----
form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const v = readForm();
  const { errors, location } = validate(v);
  showErrors(errors);
  if (Object.keys(errors).length) {
    resetResult();
    form.querySelector('[aria-invalid="true"]')?.focus();
    return;
  }

  const payload = { area_sqft: v.area, bhk: v.bhk, bath: v.bath, location };
  const myId = ++requestId;
  estimateBtn.disabled = true;
  estimateBtn.textContent = "Estimating…";
  showResult("empty", { label: "Estimating", sub: "Waiting for the model. The first request after a pause can be slow." });

  try {
    const { ok, status, body } = await request("/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (myId !== requestId) return;

    if (!ok) {
      showResult("error", { label: "No estimate", sub: errorMessage(status, body) });
      return;
    }
    const lakh = readPrice(body);
    if (!Number.isFinite(lakh) || lakh <= 0) {
      showResult("error", { label: "No estimate", sub: "The API sent a price this page cannot read." });
      return;
    }

    setStatus("online", "API online");
    const text = describePrice(lakh, v.area, location);
    showResult("done", { price: text.main, sub: text.sub });
    if (window.matchMedia("(max-width: 860px)").matches) {
      resultBox.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
  } catch (error) {
    if (myId !== requestId) return;
    console.error(error);
    const sub = error.name === "TimeoutError"
      ? "The server took too long. Try again."
      : "Could not reach the API. Check that it is running and that CORS allows this page.";
    showResult("error", { label: "No estimate", sub });
  } finally {
    if (myId === requestId) restoreButton();
  }
});

function restoreButton() {
  estimateBtn.disabled = false;
  estimateBtn.textContent = "Estimate price";
}

// Any edit makes the old estimate out of date
function discardOldResult() {
  requestId++;
  restoreButton();
  resetResult();
}

form.addEventListener("input", (event) => {
  if (event.target.name) clearError(event.target.name);
  discardOldResult();
  refreshPlan();
  updateSizeWarning();
});

form.addEventListener("reset", () => {
  showErrors({});
  setTimeout(() => {   // the browser restores the default values after this event
    discardOldResult();
    refreshPlan();
    updateSizeWarning();
  }, 0);
});

document.querySelectorAll("[data-step]").forEach((button) => {
  button.addEventListener("click", () => {
    const input = document.getElementById(button.dataset.target);
    const min = Number(input.min), max = Number(input.max);
    const current = parseNumber(input.value);
    const next = Number.isFinite(current) ? clamp(Math.round(current) + Number(button.dataset.step), min, max) : min;
    input.value = String(next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
});

// ----- Start -----
refreshPlan();
checkHealth();
loadLocations();
