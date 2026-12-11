'use client';

/**
 * Renderizador mínimo e seguro do texto do assistente: parágrafos, listas,
 * negrito e links INTERNOS. Nada de HTML, imagens ou endereços externos — o
 * texto vem de um modelo e não é confiável.
 */
import { Fragment, type ReactNode } from 'react';
import Link from 'next/link';
import { FOCUS_RING } from './styles';

const INLINE = /(!?\[[^\]\n]*\]\([^)\s]*\)|\*\*[^*\n]+\*\*)/g;
const LINK = /^(!?)\[([^\]\n]*)\]\(([^)\s]*)\)$/;
const INTERNAL = /^\/dashboard(\/[A-Za-z0-9\-_/]*)?$/;

function inline(text: string, onNavigate?: () => void): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    const link = part.match(LINK);
    if (link) {
      const [, image, label, href] = link;
      if (image || !INTERNAL.test(href)) return <Fragment key={index}>{label}</Fragment>;
      return (
        <Link key={index} href={href} onClick={onNavigate} className={`rounded underline decoration-brand underline-offset-2 ${FOCUS_RING}`}>
          {label}
        </Link>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

const LIST_ITEM = /^\s*(?:[-*•]|\d{1,2}[.)])\s+/;

export default function MessageContent({ text, onNavigate }: { text: string; onNavigate?: () => void }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  let open = false;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/^\s*#{1,6}\s+/, '');
    if (!line.trim()) {
      open = false;
      continue;
    }
    const list = LIST_ITEM.test(line);
    const last = blocks[blocks.length - 1];
    if (open && last.list === list) last.lines.push(line);
    else blocks.push({ list, lines: [line] });
    open = true;
  }

  return (
    <div className="space-y-2 break-words text-sm leading-relaxed text-content">
      {blocks.map((block, index) => (block.list ? (
        <ul key={index} className="list-disc space-y-1 pl-5">
          {block.lines.map((line, item) => <li key={item}>{inline(line.replace(LIST_ITEM, ''), onNavigate)}</li>)}
        </ul>
      ) : (
        <p key={index}>
          {block.lines.map((line, item) => (
            <Fragment key={item}>
              {item > 0 && <br />}
              {inline(line, onNavigate)}
            </Fragment>
          ))}
        </p>
      )))}
    </div>
  );
}
