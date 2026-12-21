/**
 * Branches switched off for now. Nothing is deleted: the records stay in the database and the
 * pages stay in the code. To bring a branch back, take its id out of this list.
 */
export const HIDDEN_BRANCHES = ['br_institute'];
export const branchOn = (id) => !HIDDEN_BRANCHES.includes(id);
