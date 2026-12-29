/**
 * Pure helpers for the dealer "create vehicle process" wizard: image constraints,
 * OCR field mapping, date parsing, and assembly of the `/vehicle-processes/start` payload.
 * No React or network code here so it stays easy to reason about and reuse.
 */
import { t } from '@/i18n'

/** Image MIME types — the cropper, collage, and OCR (`/ai/*`) only operate on these. */
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp']

/** Full document-upload allowlist: images plus PDF. PDFs bypass crop/collage/OCR and upload as-is. */
export const DOCUMENT_MIME_TYPES = [...IMAGE_MIME_TYPES, 'application/pdf']

/** True when a File/Blob is a PDF (used to skip the image-only crop/collage/OCR steps). */
export const isPdfFile = (file) => file?.type === 'application/pdf'

/** True when a document URL points at a PDF (used by the preview modal to pick <iframe> vs <img>). */
export const isPdfUrl = (url) => typeof url === 'string' && /\.pdf(\?|#|$)/i.test(url)

/** Max upload size enforced by the backend (`PUT /upload/file/:key`). */
export const MAX_UPLOAD_MB = 5

/** Friendly messages for AI/OCR backend error codes (OCR failures are non-fatal). */
export const AI_ERROR_MESSAGES = {
  4002: t('No image was provided for analysis.'),
  4004: t('The uploaded file is not a valid image.'),
  4005: t('Please analyze one image at a time.'),
  4290: t('OCR is busy right now (rate limit). Please enter the details manually.'),
  5020: t('Could not read the document automatically. Please enter the details manually.'),
  5021: t('Could not read the document automatically. Please enter the details manually.'),
}

/**
 * Identifies the Registration Certificate (RC) document category so OCR can be
 * auto-triggered on it. Matches loosely by name since per-dealer category names vary.
 *
 * @param {{ categoryName?: string }} category
 * @returns {boolean}
 */
export function isRcCategory(category) {
  const name = (category?.categoryName ?? '').toLowerCase()
  return /\b(rc|registration\s*cert|registration\s*certificate)\b/.test(name)
}

/**
 * Identifies an owner ID-proof document category (Aadhaar, PAN, DL, etc.) for the
 * secondary `analyze-id-proof` OCR pass.
 *
 * @param {{ categoryName?: string }} category
 * @returns {boolean}
 */
export function isIdProofCategory(category) {
  const name = (category?.categoryName ?? '').toLowerCase()
  return /\b(id|aadhaar|aadhar|pan|licen[cs]e|owner\s*id|voter|passport)\b/.test(name)
}

/**
 * Identifies a buyer ID-proof document category (so its OCR fills the BUYER, not the
 * seller). Matches a category whose name mentions "buyer".
 *
 * @param {{ categoryName?: string }} category
 * @returns {boolean}
 */
export function isBuyerIdCategory(category) {
  const name = (category?.categoryName ?? '').toLowerCase()
  return /\bbuyer\b/.test(name)
}

/**
 * The master document category of a person's ID photo: the buyer's ("Buyer ID"), or the seller's
 * (the vehicle owner: "Seller ID" / "Owner ID"). A name with "ID" in it wins over other matches. Its
 * `bothSide` ("Capture both sides") decides whether the buyer/seller forms ask for front + back.
 *
 * @param {Array<{ categoryName?: string, bothSide?: boolean }>} categories - the master catalog
 * @param {'BUYER'|'SELLER'} personType
 * @returns {{ categoryName: string, bothSide: boolean }|null}
 */
export function findPersonIdCategory(categories, personType) {
  const pattern = personType === 'SELLER' ? /\b(seller|owner)\b/i : /\bbuyer\b/i
  const matches = (categories ?? []).filter((c) => pattern.test(c?.categoryName ?? ''))
  return matches.find((c) => /\bid\b/i.test(c.categoryName)) ?? matches[0] ?? null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/**
 * Parses an OCR date (e.g. "09-Feb-2012" or "2012-02-09") into a `YYYY-MM-DD` string
 * for a date input / the API. Returns `null` when it cannot be parsed confidently.
 *
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
export function parseOcrDate(value) {
  if (!value || typeof value !== 'string') return null
  const raw = value.trim()
  if (!raw) return null

  // Already ISO-ish: YYYY-MM-DD
  const iso = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) {
    const [, y, m, d] = iso
    return toIsoDate(Number(y), Number(m) - 1, Number(d))
  }

  // dd-MMM-yyyy or dd/MMM/yyyy (e.g. 09-Feb-2012)
  const named = raw.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,})[-/\s](\d{4})$/)
  if (named) {
    const [, d, monthName, y] = named
    const monthIndex = MONTHS.indexOf(monthName.slice(0, 3).toLowerCase())
    if (monthIndex >= 0) return toIsoDate(Number(y), monthIndex, Number(d))
  }

  // dd-mm-yyyy or dd/mm/yyyy
  const numeric = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (numeric) {
    const [, d, m, y] = numeric
    return toIsoDate(Number(y), Number(m) - 1, Number(d))
  }

  return null
}

function toIsoDate(year, monthIndex, day) {
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(monthIndex) ||
    !Number.isFinite(day) ||
    monthIndex < 0 ||
    monthIndex > 11 ||
    day < 1 ||
    day > 31
  ) {
    return null
  }
  const mm = String(monthIndex + 1).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

/**
 * Composes a single address string from OCR address parts (the start payload's
 * person `address` is one field, while OCR splits city/state/pincode).
 *
 * @param {{ address?: string, city?: string, state?: string, pincode?: string }} parts
 * @returns {string}
 */
export function composeAddress(parts = {}) {
  const { address, city, state, pincode } = parts
  const line = [address, city, state].map((s) => (s ?? '').trim()).filter(Boolean).join(', ')
  const pin = (pincode ?? '').trim()
  return [line, pin].filter(Boolean).join(' - ')
}

/**
 * Maps the RC OCR response (`/ai/analyze-image`) onto the verify-form field shape.
 * Only includes fields the OCR actually returned (callers should not clobber edits).
 *
 * @param {{ vehicleInfo?: object, ownerInfo?: object }} data
 * @returns {object}
 */
export function mapRcOcrToForm(data = {}) {
  const v = data.vehicleInfo ?? {}
  const o = data.ownerInfo ?? {}
  return {
    registrationNumber: clean(v.vehicleNo),
    chassisNumber: clean(v.chassisNo),
    engineNumber: clean(v.engineNo),
    vehicleType: clean(v.vehicleType),
    make: clean(v.make),
    model: clean(v.model),
    registrationDate: parseOcrDate(v.registrationDate) ?? '',
    manufactureMonth: toMonthValue(v.manufactureMonth),
    manufactureYear: toYearValue(v.manufactureYear),
    sellerName: clean(o.fullName),
    sellerAddress: composeAddress(o),
  }
}

/** Coerces an OCR manufacture-month value (number, "6", or "Jun"/"June") to "1".."12" or "". */
function toMonthValue(value) {
  if (value == null || value === '') return ''
  const n = Number(value)
  if (Number.isInteger(n) && n >= 1 && n <= 12) return String(n)
  const idx = MONTHS.indexOf(String(value).trim().slice(0, 3).toLowerCase())
  return idx >= 0 ? String(idx + 1) : ''
}

/** Coerces an OCR manufacture-year value to a 4-digit year string or "". */
function toYearValue(value) {
  if (value == null || value === '') return ''
  const n = Number(String(value).trim())
  return Number.isInteger(n) && n >= 1900 && n <= 3000 ? String(n) : ''
}

/**
 * Maps the ID-proof OCR response (`/ai/analyze-id-proof`) onto owner fields.
 *
 * @param {object} data
 * @returns {{ sellerName: string, sellerAddress: string }}
 */
export function mapIdOcrToForm(data = {}) {
  return {
    sellerName: clean(data.fullName),
    sellerAddress: composeAddress(data),
  }
}

/** Maps an ID-proof OCR result to generic person fields (name + composed address). */
export function mapIdProofToPerson(data = {}) {
  return {
    name: clean(data.fullName),
    address: composeAddress(data),
  }
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/** Error for a seller/buyer "Other number" that repeats the same person's main mobile. */
export const SAME_AS_MOBILE_MESSAGE = t('Same as the mobile number')

/**
 * Whether a person's optional other number is filled in AND equals their main mobile.
 *
 * @param {string|null|undefined} mobile
 * @param {string|null|undefined} alternateMobile
 * @returns {boolean}
 */
export function isSameAsMobile(mobile, alternateMobile) {
  const alternate = clean(alternateMobile)
  return alternate !== '' && alternate === clean(mobile)
}

/**
 * A person's other number as the API takes it (`alternateMobile`): the 10 digits, or `null` when empty.
 *
 * @param {string|null|undefined} value
 * @returns {string|null}
 */
export function toAlternateMobile(value) {
  return clean(value) || null
}

/**
 * Builds the `POST /vehicle-processes/start` request body from the verify-form
 * values and the uploaded photo slots. `dealerId` is omitted (taken from the JWT).
 *
 * @param {object} values - Verify-form values (vehicle + seller + reference).
 * @param {Array<{ category: string, fileKey: string|null, status: string }>} uploadedPhotos
 * @returns {object}
 */
/**
 * Whether the wizard's sale date is saved: it becomes the sold date, so only for a process created as
 * Sold or Complete, with a buyer.
 *
 * @param {object} values - Wizard form values.
 */
export function saleDateKept(values) {
  return Boolean(values?.addBuyer && values?.saleDate && (values.status === 'SOLD' || values.status === 'COMPLETE'))
}

export function assembleStartPayload(values, uploadedPhotos = []) {
  const v = values ?? {}
  const payload = {
    registrationNumber: (v.registrationNumber ?? '').trim(),
  }

  // Optional vehicle fields — omit when empty so the upsert comparison stays clean.
  assignIfPresent(payload, 'chassisNumber', v.chassisNumber)
  assignIfPresent(payload, 'engineNumber', v.engineNumber)
  assignIfPresent(payload, 'vehicleType', v.vehicleType)
  assignIfPresent(payload, 'make', v.make)
  assignIfPresent(payload, 'model', v.model)
  payload.registrationDate = v.registrationDate ? v.registrationDate : null
  if (v.manufactureMonth) payload.manufactureMonth = Number(v.manufactureMonth)
  if (v.manufactureYear) payload.manufactureYear = Number(v.manufactureYear)

  // Persons — seller and optional buyer. A person needs BOTH a name and a mobile
  // (the backend requires both), so only complete persons are sent.
  const persons = []
  const sellerName = (v.sellerName ?? '').trim()
  const sellerMobile = (v.sellerMobile ?? '').trim()
  if (sellerName && sellerMobile) {
    persons.push({
      personName: sellerName,
      mobileNumber: sellerMobile,
      alternateMobile: toAlternateMobile(v.sellerAlternateMobile),
      personType: 'SELLER',
      address: (v.sellerAddress ?? '').trim() || null,
    })
  }
  const buyerName = (v.buyerName ?? '').trim()
  const buyerMobile = (v.buyerMobile ?? '').trim()
  if (v.addBuyer && buyerName && buyerMobile) {
    persons.push({
      personName: buyerName,
      mobileNumber: buyerMobile,
      alternateMobile: toAlternateMobile(v.buyerAlternateMobile),
      personType: 'BUYER',
      address: (v.buyerAddress ?? '').trim() || null,
    })
  }
  payload.persons = persons

  // Prices are independent process attributes — record what was paid/received regardless of
  // whether the seller/buyer person is captured (the backend no longer couples them).
  if (isMoney(v.purchasePrice)) payload.purchasePrice = Number(v.purchasePrice)
  if (isMoney(v.salePrice)) payload.salePrice = Number(v.salePrice)

  // Uploaded document photos — imageName is the storage fileKey, not the URL.
  payload.uploadPhotos = uploadedPhotos
    .filter((slot) => slot.status === 'uploaded' && slot.fileKey)
    .map((slot) => ({ category: slot.category, imageName: slot.fileKey }))

  // Separate references for the seller (SELL) and the buyer (BUY); each optional, at most one per type.
  const processReferences = []
  if (v.sellerReferenceId) processReferences.push({ referenceId: v.sellerReferenceId, referenceType: 'SELL' })
  if (v.buyerReferenceId) processReferences.push({ referenceId: v.buyerReferenceId, referenceType: 'BUY' })
  payload.processReferences = processReferences

  // Fixed lifecycle status — include ONLY a terminal value (SOLD/COMPLETE/SCRAP). Omit when null/Open
  // so the backend creates an OPEN (status-less) process.
  if (v.status === 'SOLD' || v.status === 'COMPLETE' || v.status === 'SCRAP') {
    payload.status = v.status
  }

  // Optional free-text deal number — include only when non-empty.
  const dealNumber = (v.dealNumber ?? '').trim()
  if (dealNumber) payload.dealNumber = dealNumber

  // Purchase day; sale day only when it is kept (see saleDateKept). The created date is automatic.
  if (v.purchaseDate) payload.purchaseDate = v.purchaseDate
  if (saleDateKept(v)) payload.saleDate = v.saleDate

  return payload
}

function assignIfPresent(target, key, value) {
  const v = typeof value === 'string' ? value.trim() : value
  if (v !== undefined && v !== null && v !== '') target[key] = v
}

/** True when `value` is a non-empty string that parses to a finite number. */
function isMoney(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  return trimmed !== '' && Number.isFinite(Number(trimmed))
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || ''

/**
 * Makes an uploaded-file URL load through the same origin in proxied dev. The backend
 * returns absolute URLs (e.g. http://<lan-ip>:4002/uploads/<key>) which aren't always
 * reachable cross-origin from the browser; when the app talks to the API via a relative
 * base (Vite proxy), rewrite to the same-origin path so <img>/fetch go through the proxy.
 * In production (absolute API base) the URL is returned unchanged.
 *
 * @param {string} url
 * @returns {string}
 */
export function toAppImageUrl(url) {
  if (!url || !API_BASE.startsWith('/')) return url
  try {
    const u = new URL(url)
    return u.pathname + u.search
  } catch {
    return url
  }
}
