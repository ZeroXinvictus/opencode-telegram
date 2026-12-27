const escape = text => String(text)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll("\"", "&quot;")

const bold = new RegExp("\\*\\*([^\\n]+?)\\*\\*", "g")
const italic = new RegExp("(^|[^\\w*])\\*([^*\\s][^*\\n]*?)\\*(?![\\w*])", "g")
const strike = new RegExp("~~([^\\n]+?)~~", "g")
const link = new RegExp("\\[([^\\]\\n]+)\\]\\((https?:[^\\s)]+)\\)", "g")

const inline = text => String(text)
  .split(new RegExp("(`[^`\\n]+`)"))
  .map(part => part.length > 2 && part.startsWith("`") && part.endsWith("`")
    ? `<code>${escape(part.slice(1, -1))}</code>`
    : escape(part)
      .replace(link, "<a href=\"$2\">$1</a>")
      .replace(bold, "<b>$1</b>")
      .replace(italic, "$1<i>$2</i>")
      .replace(strike, "<s>$1</s>"))
  .join("")

const fence = new RegExp("^\\s*(```|~~~)\\s*([\\w+-]*)")
const heading = new RegExp("^(#{1,6})\\s+(.*)")
const bullet = new RegExp("^\\s*[-*+]\\s+(.*)")
const numbered = new RegExp("^\\s*(\\d+)[.)]\\s+(.*)")
const divider = new RegExp("^\\s*\\|?\\s*:?-{2,}[-:|\\s]*$")
const rule = new RegExp("^\\s*(-{3,}|\\*{3,}|_{3,})\\s*$")

const cells = line => line.trim().replace(new RegExp("^\\||\\|$", "g"), "").split("|").slice(0, 20).map(cell => cell.trim())

function render(source) {
  const lines = String(source).split("\r").join("").split("\n")
  const out = []
  let paragraph = []
  const flush = () => {
    if (paragraph.length) out.push(`<p>${paragraph.map(inline).join("<br>")}</p>`)
    paragraph = []
  }
  const take = test => {
    const found = []
    while (index < lines.length && test(lines[index])) found.push(lines[index++])
    return found
  }
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    let match
    if ((match = line.match(fence))) {
      flush()
      index++
      const code = take(item => !item.trim().startsWith(match[1]))
      index++
      const language = match[2] ? ` class="language-${match[2]}"` : ""
      out.push(`<pre><code${language}>${escape(code.join("\n"))}</code></pre>`)
    } else if (line.includes("|") && divider.test(lines[index + 1] || "")) {
      flush()
      const head = cells(line)
      index += 2
      const body = take(item => item.includes("|"))
      out.push("<table bordered striped compact><tr>" + head.map(cell => `<th>${inline(cell)}</th>`).join("") + "</tr>"
        + body.map(row => "<tr>" + cells(row).map(cell => `<td>${inline(cell)}</td>`).join("") + "</tr>").join("") + "</table>")
    } else if ((match = line.match(heading))) {
      flush()
      index++
      out.push(`<h${Math.min(match[1].length + 3, 6)}>${inline(match[2])}</h${Math.min(match[1].length + 3, 6)}>`)
    } else if (rule.test(line)) {
      flush()
      index++
      out.push("<hr/>")
    } else if (bullet.test(line)) {
      flush()
      out.push("<ul>" + take(item => bullet.test(item)).map(item => `<li>${inline(item.match(bullet)[1])}</li>`).join("") + "</ul>")
    } else if ((match = line.match(numbered))) {
      flush()
      out.push(`<ol start="${match[1]}">` + take(item => numbered.test(item)).map(item => `<li>${inline(item.match(numbered)[2])}</li>`).join("") + "</ol>")
    } else if (line.startsWith(">")) {
      flush()
      out.push("<blockquote>" + take(item => item.startsWith(">")).map(item => inline(item.slice(1).trim())).join("<br>") + "</blockquote>")
    } else {
      if (line.trim()) paragraph.push(line)
      else flush()
      index++
    }
  }
  flush()
  return out.join("")
}

module.exports = { render, escape, inline }
