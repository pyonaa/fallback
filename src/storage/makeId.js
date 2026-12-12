// Turns a system or department name into its ID, following docs/ARCHITECTURE.md section 2.
// "Ward 3B" becomes "ward-3b", "Café" becomes "cafe" and "Lab  orders" becomes "lab-orders".
// If that ID is already used, it adds -2, -3 and so on: "ward-3b-2".
//
// getExisting reads a saved record by ID, for example getSystem or getDepartment
// from ./index.js. It gives back nothing (undefined) when the ID is free.
// Returns '' when nothing is left of the name, so the caller can refuse to save.
//
// Known limit: two admins saving the same name at the same moment could both get the same ID.
export const makeId = async (name, getExisting) => {
  const base = String(name ?? '')
    .trim()
    .normalize('NFD') // splits a letter like "é" into "e" plus a separate accent mark
    .replace(/[̀-ͯ]/g, '') // removes those accent marks
    .toLowerCase()
    .replace(/ /g, '-') // spaces become "-"
    .replace(/[^a-z0-9-]/g, '') // keeps only a–z, 0–9 and "-"
    .replace(/-+/g, '-') // turns "--" or "---" into a single "-"
    .replace(/^-|-$/g, ''); // removes a "-" at the start or end

  if (!base) return '';

  let id = base;
  let number = 2;
  while ((await getExisting(id)) !== undefined) {
    id = `${base}-${number}`;
    number += 1;
  }
  return id;
};
