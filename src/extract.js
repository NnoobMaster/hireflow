// Pull plain text out of a JD or CV file (.docx, .pdf, .txt, .md)
const fs = require('fs/promises');
const path = require('path');
const mammoth = require('mammoth');
// Import the lib file directly: pdf-parse's index runs a debug test on load.
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

const SUPPORTED = ['.docx', '.pdf', '.txt', '.md'];

async function extractText(filePath, originalName = filePath) {
  const ext = path.extname(originalName).toLowerCase();
  if (!SUPPORTED.includes(ext)) {
    throw new Error(`Unsupported file type "${ext}". Please use ${SUPPORTED.join(', ')} (save old .doc files as .docx).`);
  }
  const buf = await fs.readFile(filePath);
  let text;
  if (ext === '.docx') text = (await mammoth.extractRawText({ buffer: buf })).value;
  else if (ext === '.pdf') text = (await pdfParse(buf)).text;
  else text = buf.toString('utf8');

  text = text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 50) throw new Error('Could not read enough text from this file. Is it a scanned image PDF?');
  return text;
}

// Check real file type from its first bytes (don't trust the extension alone)
async function sniffType(filePath) {
  const fh = await fs.open(filePath, 'r');
  const { buffer } = await fh.read(Buffer.alloc(4), 0, 4, 0);
  await fh.close();
  if (buffer.toString('latin1') === '%PDF') return '.pdf';
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) return '.docx';
  return null;
}

module.exports = { extractText, sniffType, SUPPORTED };
