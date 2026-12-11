import type { Diagnostic } from '../../domain/research/adapter';

export const maxYamlBytes = 256 * 1024;

export class InvalidYaml extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.code);
  }
}

export function checkYamlSize(bytes: number) {
  if (bytes > maxYamlBytes) {
    throw new InvalidYaml({
      code: 'FILE_TOO_LARGE',
      message: 'YAML 上限为 256 KiB。',
    });
  }
}

export function locateYamlDiagnostic(
  editor: HTMLTextAreaElement | null,
  { line, column }: NonNullable<Diagnostic['location']>,
) {
  if (!editor) return;
  const lines = editor.value.split('\n');
  const text = lines[line - 1];
  if (text === undefined) return;

  const characters = [...text];
  const prefix = lines
    .slice(0, line - 1)
    .reduce((offset, preceding) => offset + preceding.length + 1, 0);
  const offset = prefix + characters.slice(0, column - 1).join('').length;
  const details = editor.closest('details');
  if (details) details.open = true;
  editor.focus();
  editor.setSelectionRange(
    offset,
    offset + (characters[column - 1]?.length ?? 0),
  );
}
