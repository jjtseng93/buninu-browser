// A small independent fixture with live text, no embedded fonts and no
// third-party assets. Each page contains both a label and a solid marker.
export function pdfBytes(labels = ["Page one","Page two","Page three"], {cjk = false, rotated = false} = {}) {
  const refs = labels.map((_, i) => (5+i*2) + " 0 R");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Count ${labels.length} /Kids [${refs.join(" ")}] >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /MSung-Light /Encoding /UniCNS-UCS2-H /DescendantFonts [<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MSung-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (CNS1) /Supplement 4 >> /DW 1000 >>] >>",
  ];
  for (const [index,label] of labels.entries()) {
    const stream = `0.9 0.1 0.2 rg 20 20 55 24 re f 0 g BT /F1 23 Tf 20 195 Td (${label}) Tj` +
      (cjk ? " /F2 22 Tf 0 -40 Td <7E419AD44E2D6587> Tj" : "") + " ET";
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 320 240] ${rotated ? "/Rotate 90 /CropBox [10 10 310 230]" : ""}
      /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6+2*index} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let pdf = "%PDF-1.7\n", offsets = "0000000000 65535 f \n";
  for (const [i, object] of objects.entries()) {
    offsets += String(pdf.length).padStart(10,"0") + " 00000 n \n";
    pdf += `${i+1} 0 obj\n${object}\nendobj\n`;
  }
  const size = objects.length+1;
  return new TextEncoder().encode(pdf+`xref\n0 ${size}\n${offsets}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}
