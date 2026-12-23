export const encodings = ["HEX", "Base64", "UTF-8"];
const utf8 = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function preferredEncoding(key) {
  try {
    const value = localStorage.getItem(key);
    if (encodings.includes(value)) return value;
  } catch {
    // Storage can be unavailable in private browsing.
  }
  return "HEX";
}

export function decodeBytes(text, encoding) {
  if (encoding === "UTF-8") {
    if (!text.isWellFormed()) throw new Error("Enter valid UTF-8 text.");
    return utf8.encode(text);
  }
  const digits = text.replace(/\s/g, "");
  if (encoding === "Base64") {
    try {
      return Uint8Array.fromBase64(digits, { lastChunkHandling: "strict" });
    } catch {
      throw new Error("Enter valid Base64 with padding.");
    }
  }
  if (!/^[0-9a-f]*$/i.test(digits)) throw new Error("Use only hexadecimal digits (0–9, a–f).");
  if (digits.length % 2) throw new Error("Enter two hexadecimal digits per byte.");
  return Uint8Array.fromHex(digits);
}

function encodeBytes(bytes, encoding, multiple) {
  if (encoding === "HEX") return bytes.toHex();
  if (encoding === "Base64") return bytes.toBase64();
  let text;
  try {
    text = decoder.decode(bytes);
  } catch {
    throw new Error("These bytes are not valid UTF-8.");
  }
  // Textareas normalize carriage returns to line feeds.
  if (!multiple && text.includes("\r")) throw new Error("Use HEX or Base64 to preserve carriage returns.");
  return text;
}

export function convertBinary(text, from, to, multiple) {
  if (text === "") return "";
  const convert = (value) => encodeBytes(decodeBytes(value, from), to, multiple);
  if (!multiple) return convert(text);
  let items;
  try {
    items = JSON.parse(text);
  } catch {
    throw new Error("Enter a JSON array of strings.");
  }
  if (!Array.isArray(items)) throw new Error("Enter a JSON array of strings.");
  return JSON.stringify(items.map((item, index) => {
    if (item === null) return null;
    if (typeof item !== "string") throw new Error(`Item ${index + 1} must be a string.`);
    try {
      return convert(item);
    } catch (error) {
      throw new Error(`Item ${index + 1}: ${error.message}`);
    }
  }));
}

export function binaryHex(draft, multiple) {
  return convertBinary(draft.text, draft.encoding, "HEX", multiple);
}

export function binaryView(value, encoding, multiple) {
  if (typeof value !== "string") return value;
  try {
    return { text: encoding === "HEX" ? value : convertBinary(value, "HEX", encoding, multiple), encoding };
  } catch {
    return { text: value, encoding: "HEX" };
  }
}
