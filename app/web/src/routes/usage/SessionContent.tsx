import { VaultMarkdown } from '../../components/VaultMarkdown.js';
import { SessionReferences } from '../../components/SessionReferences.js';
export { SessionReferences } from '../../components/SessionReferences.js';

export function SessionContent({ text, literal = false }: { text: string; literal?: boolean }) {
  return literal
    ? <div className="whitespace-pre-wrap break-words font-mono text-sm leading-relaxed"><SessionReferences text={text} /></div>
    : <VaultMarkdown text={text} sessionLinks breaks className="prose max-w-none break-words text-[1.1rem] leading-[1.75] [&_pre]:overflow-auto [&_pre]:whitespace-pre-wrap" />;
}
