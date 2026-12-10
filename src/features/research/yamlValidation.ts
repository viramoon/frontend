import type { Diagnostic } from '../../domain/research/adapter';

export const maxYamlBytes = 256 * 1024;

export class InvalidYaml extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.code);
  }
}
