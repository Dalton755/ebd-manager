// Converte a resposta da Google Docs API (documents.get) em texto simples (Missão 03).
// Preserva parágrafos, quebras, tabelas (célula por linha) e a numeração automática de listas.
const roman = n => {
 const map = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
 let out = "";
 for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
 return out;
};
function glyph(n, type) {
 switch (type) {
  case "DECIMAL": return String(n);
  case "ZERO_DECIMAL": return n < 10 ? "0" + n : String(n);
  case "ALPHA": return String.fromCharCode(96 + ((n - 1) % 26) + 1);
  case "UPPER_ALPHA": return String.fromCharCode(64 + ((n - 1) % 26) + 1);
  case "ROMAN": return roman(n).toLowerCase();
  case "UPPER_ROMAN": return roman(n);
  default: return null;
 }
}

export function googleDocToText(doc, maxChars = 200000) {
 const lists = doc?.lists ?? {};
 const counters = new Map();
 const lines = [];
 let size = 0;
 const paragraphText = p => (p.elements ?? []).map(e => e.textRun?.content ?? (e.horizontalRule ? "\n" : "")).join("").replace(/\u000b/g, "\n").replace(/\n$/, "");
 const walk = content => {
  for (const el of content ?? []) {
   if (size > maxChars) return;
   if (el.paragraph) {
    let text = paragraphText(el.paragraph);
    const bullet = el.paragraph.bullet;
    if (bullet && text.trim()) {
     const level = bullet.nestingLevel ?? 0;
     const props = lists[bullet.listId]?.listProperties?.nestingLevels?.[level];
     const c = counters.get(bullet.listId) ?? [];
     for (let i = 0; i < level; i++) if (c[i] === undefined) c[i] = 0;
     c[level] = (c[level] ?? (props?.startNumber ?? 1) - 1) + 1;
     c.length = level + 1;
     counters.set(bullet.listId, c);
     const g = glyph(c[level], props?.glyphType);
     if (g !== null && props) {
      const format = props.glyphFormat || "%" + level + ".";
      const label = format.replace(/%(\d)/g, (_, d) => {
       const i = Number(d);
       return i === level ? g : glyph(c[i] ?? 1, lists[bullet.listId]?.listProperties?.nestingLevels?.[i]?.glyphType) ?? "";
      });
      text = label.trim() + " " + text.trim();
     }
    }
    lines.push(text); size += text.length;
   } else if (el.table) {
    for (const row of el.table.tableRows ?? []) for (const cell of row.tableCells ?? []) walk(cell.content);
   } else if (el.tableOfContents) {
    continue;
   }
  }
 };
 walk(doc?.body?.content);
 return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, maxChars);
}

// Aceita só links de documentos do Google Docs e devolve o identificador.
export function googleDocId(link) {
 if (typeof link !== "string" || link.length > 500) return null;
 let url;
 try { url = new URL(link.trim()); } catch { return null; }
 if (url.protocol !== "https:" || url.hostname !== "docs.google.com") return null;
 const m = url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,128})(?:\/|$)/);
 return m ? m[1] : null;
}
