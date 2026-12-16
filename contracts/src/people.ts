import { PersonRef } from "./api/views.js";

/**
 * Initials, one rule for every screen: the first letters of the first two words of the name ('Camille Lefèvre'
 * → 'CL', 'Marc Dumont-Vanderstraeten' → 'MD'); a one-word name gives its first two letters ('Accountant' → 'AC').
 * Upper case, accents kept.
 */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter((w) => w.length > 0);
  const [first, second] = words;
  if (first === undefined) return "";
  const letters = second === undefined ? Array.from(first).slice(0, 2) : [Array.from(first)[0] ?? "", Array.from(second)[0] ?? ""];
  return letters.join("").toLocaleUpperCase("fr-BE");
}

/** The PersonRef of a person record: the ONE helper every lane uses (domain-approval's refOf included). */
export function personRef(person: { id: string; name: string }): PersonRef {
  return PersonRef.parse({ id: person.id, name: person.name, initials: initialsOf(person.name) });
}
