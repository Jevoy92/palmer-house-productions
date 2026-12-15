const maxSize = 12 * 1024 * 1024;
const maxPages = 12;
const maxCharacters = 24000;
type TextDetector = new () => { detect(image: ImageBitmap): Promise<Array<{ rawValue: string }>> };

function localDetector() {
  return (globalThis as typeof globalThis & { TextDetector?: TextDetector }).TextDetector;
}

export function supportsBrandPhoto() {
  return typeof localDetector() === "function" && typeof createImageBitmap === "function";
}

// Offer a public domain only. Never copy a private URL path, email address or query to research.
export function brandDocumentClue(text: string) {
  for (const token of text.split(/[\s<>"'(),]+/)) {
    const host = token.match(
      /^(?:https?:\/\/)?((?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63})(?:[/?#]|[.;!]?\s*$)/i,
    )?.[1];
    if (host && !/\.(?:internal|local|localhost|test|invalid|onion)$/i.test(host))
      return "https://" + host.toLowerCase();
  }
  return "";
}

async function readPDF(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const invalid = "Choose an unlocked PDF with no more than 12 pages.";
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error(invalid);
  const { getDocumentProxy, extractText } = await import("unpdf");
  try {
    const pdf = await getDocumentProxy(bytes, { disableFontFace: true });
    try {
      if (pdf.numPages > maxPages) throw new Error(invalid);
      return (await extractText(pdf, { mergePages: true })).text;
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch {
    throw new Error(invalid);
  }
}

async function readImage(file: File) {
  const Detector = localDetector();
  if (!Detector || !supportsBrandPhoto())
    throw new Error("This browser can’t read text from photos. Choose a PDF or text file instead.");
  try {
    const image = await createImageBitmap(file, { resizeWidth: 1600 });
    try {
      const lines = await new Detector().detect(image);
      return lines.map((line) => line.rawValue).join("\n");
    } finally {
      image.close();
    }
  } catch {
    throw new Error("This photo couldn’t be read here. Try a clearer photo or a text file.");
  }
}

export async function readBrandFile(file: File) {
  if (file.size > maxSize) throw new Error("Choose a file up to 12 MB.");
  let text: string;
  if (/\.pdf$/i.test(file.name)) text = await readPDF(file);
  else if (/\.(txt|md)$/i.test(file.name)) {
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (text.includes("\0")) throw new Error();
    } catch {
      throw new Error("Choose a UTF-8 text file.");
    }
  } else if (/\.(png|jpe?g|webp)$/i.test(file.name)) text = await readImage(file);
  else throw new Error("Choose a PDF, plain text or Markdown file.");
  text = text.trim();
  if (text.length < 5)
    throw new Error("No readable text found. Choose a text-based PDF or type your details.");
  if (text.length > maxCharacters)
    throw new Error("Choose a shorter document with up to 24,000 characters.");
  return { clue: brandDocumentClue(text), description: text.slice(0, 1500) };
}
