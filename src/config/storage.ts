/* Browser storage keys. Deliberately neutral (not the brand name), so renaming the project never orphans what browsers hold. */
const PREFIX = "nb1";
export const storageKey = (...parts: string[]) => [PREFIX, ...parts].join(".");
