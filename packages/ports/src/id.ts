export interface IdPort {
  /** A new UUIDv7. Strictly increasing within one process. */
  newId(): string;
}
