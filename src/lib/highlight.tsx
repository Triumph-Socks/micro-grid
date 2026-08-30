import type { ReactNode } from "react";

interface Rule {
  cls: string;
  re: RegExp;
}

const TS_KEYWORDS =
  "abstract|any|as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|false|finally|for|from|function|get|if|implements|import|in|instanceof|interface|keyof|let|new|null|of|private|protected|public|readonly|return|set|static|switch|this|throw|true|try|type|typeof|undefined|var|void|while|yield";

const SQL_KEYWORDS =
  "create|table|extension|if|not|exists|type|as|enum|primary|key|references|unique|check|default|with|select|from|where|and|or|in|into|declare|begin|end|function|returns|trigger|language|plpgsql|before|insert|on|for|each|row|execute|replace|materialized|view|continuous|group|by|order|desc|limit|values|index|using|bigint|bigserial|int|integer|numeric|text|uuid|boolean|timestamptz|interval|null|revoke|update|delete|public|grant|constraint|deferrable|initially|deferred|after|exception|raise|new|old|coalesce|sum|filter|avg|max|min|returning|set|geography|point|serial|of";

export type Lang = "ts" | "sql" | "json" | "mermaid" | "topic";

function rulesFor(lang: Lang): Rule[] {
  switch (lang) {
    case "ts":
      return [
        { cls: "tok-com", re: /\/\/[^\n]*|\/\*[\s\S]*?\*\//g },
        { cls: "tok-str", re: /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g },
        { cls: "tok-kw", re: new RegExp(`\\b(?:${TS_KEYWORDS})\\b`, "g") },
        { cls: "tok-num", re: /\b0x[0-9a-fA-F]+\b|\b\d[\d_]*(?:\.\d+)?\b/g },
        { cls: "tok-type", re: /\b[A-Z][A-Za-z0-9_]*(?:<[^\n]*?>)?\b/g },
        { cls: "tok-fn", re: /\b[a-z_$][\w$]*(?=\s*\()/g },
      ];
    case "sql":
      return [
        { cls: "tok-com", re: /--[^\n]*|\/\*[\s\S]*?\*\//g },
        { cls: "tok-str", re: /'(?:''|\\.|[^'\\\n])*'|\$\$[\s\S]*?\$\$/g },
        { cls: "tok-kw", re: new RegExp(`\\b(?:${SQL_KEYWORDS})\\b`, "gi") },
        { cls: "tok-num", re: /\b\d+(?:\.\d+)?\b/g },
        { cls: "tok-fn", re: /\b[a-z_][\w]*(?=\s*\()/gi },
      ];
    case "json":
      return [
        { cls: "tok-fn", re: /"(?:\\.|[^"\\])*"(?=\s*:)/g },
        { cls: "tok-str", re: /"(?:\\.|[^"\\])*"/g },
        { cls: "tok-kw", re: /\b(?:true|false|null)\b/g },
        { cls: "tok-num", re: /-?\b\d+(?:\.\d+)?\b/g },
      ];
    case "mermaid":
      return [
        { cls: "tok-com", re: /%%[^\n]*/g },
        { cls: "tok-str", re: /"[^"\n]*"/g },
        { cls: "tok-kw", re: /\b(?:flowchart|graph|subgraph|end|direction|LR|TB|TD|RTL)\b/g },
        { cls: "tok-punc", re: /-{2,}>?|=+>|\.-+>|\|[^|\n]*\|/g },
        { cls: "tok-fn", re: /\b[A-Z][A-Z0-9_]*(?=\s*[\[(])/g },
      ];
    case "topic":
      return [
        { cls: "tok-com", re: /#[^\n]*/g },
        { cls: "tok-kw", re: /\b(?:QoS|RETAINED|LWT|TLS|mTLS)\b/g },
        { cls: "tok-str", re: /\+/g },
        { cls: "tok-fn", re: /vshare\/[\w/+{}$#-]*/g },
      ];
  }
}

export function highlight(code: string, lang: Lang): ReactNode[] {
  const rules = rulesFor(lang);
  const nodes: ReactNode[] = [];
  let pos = 0;
  let key = 0;

  while (pos < code.length) {
    let best: { index: number; length: number; cls: string } | null = null;
    for (const r of rules) {
      r.re.lastIndex = pos;
      const m = r.re.exec(code);
      if (m) {
        if (!best || m.index < best.index) {
          best = { index: m.index, length: m[0].length, cls: r.cls };
        }
        if (best.index === pos) break; // rule priority at this offset
      }
    }
    if (!best) {
      nodes.push(code.slice(pos));
      break;
    }
    if (best.index > pos) nodes.push(code.slice(pos, best.index));
    nodes.push(
      <span key={key++} className={best.cls}>
        {code.slice(best.index, best.index + best.length)}
      </span>
    );
    pos = best.index + Math.max(1, best.length);
  }
  return nodes;
}

export function Code({ code, lang }: { code: string; lang: Lang }) {
  return (
    <pre className="code">
      <code>{highlight(code, lang)}</code>
    </pre>
  );
}
