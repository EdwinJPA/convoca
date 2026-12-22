const DRAFT_TTL_MS = 15 * 60 * 1000;

const pendingRaids = new Map();

const openDraft = (draftId, draft) => {
  pendingRaids.set(draftId, draft);
  setTimeout(() => pendingRaids.delete(draftId), DRAFT_TTL_MS).unref();
  return draft;
};

module.exports = { pendingRaids, openDraft };
