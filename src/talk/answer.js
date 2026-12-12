// Checks one finished answer the way the panel sees it: cleaned, parsed with the streaming parser,
// then the pet line and the components it used. Shared by the model eval; the session can use it too.
const { createStreamingParser, createParser } = require('@openuidev/lang-core');
const { library } = require('./library');
const { cleanOpenUI, repairNote, fixRoot, fixArgs } = require('./llm');

const schema = library.toJSONSchema();
const PET_MAX_CHARS = 24;
const PET_MAX_WORDS = 5;

// every component (Timer) and action step (@PetDo) in a parsed tree, in order
function used(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => used(n, out));
  else if (node && typeof node === 'object') {
    if (node.type === 'element' && node.typeName) out.push(node.typeName);
    if (node.k === 'Comp' && node.name) out.push('@' + node.name);
    for (const v of Object.values(node)) if (v && typeof v === 'object') used(v, out);
  }
  return out;
}

// Only patch a malformed program or genuinely disconnected statements. Rewriting a
// correct inline Stack can corrupt commas in the user's strings.
function finishAnswer(source, result) {
  const { meta } = result;
  const badRoot = !result.root || result.root.typeName !== 'Stack';
  if (badRoot || meta.errors.length || meta.orphaned?.length || meta.unresolved.length) {
    const pre = badRoot || meta.errors.length || meta.unresolved.length ? fixArgs(source) : source;
    const fixed = fixRoot(pre);
    if (fixed !== source) {
      const candidate = createParser(schema, 'Stack').parse(fixed);
      const curOrph = meta.orphaned?.length || 0;
      const candOrph = candidate.meta.orphaned?.length || 0;
      const ok =
        candidate.root &&
        (!result.root ||
          (candidate.meta.errors.length <= meta.errors.length &&
            candidate.meta.unresolved.length <= meta.unresolved.length &&
            candOrph <= curOrph &&
            (result.root.typeName !== 'Stack' || candidate.root.typeName === 'Stack')));
      if (ok) return { source: fixed, result: candidate };
    }
  }
  return { source, result };
}

// raw: the model's full text. Returns what the panel would draw and how it measures up.
function checkAnswer(raw) {
  const original = cleanOpenUI(String(raw || ''));
  const { source, result } = finishAnswer(original, createStreamingParser(schema, 'Stack').set(original, true));
  const { root, meta } = result;
  const first = root?.props?.children?.[0];
  const petNode = first?.typeName === 'Pet' ? first : null;
  const pet = petNode ? { text: String(petNode.props.text || ''), mood: petNode.props.mood || null } : null;
  const words = pet ? pet.text.trim().split(/\s+/).filter(Boolean).length : 0;
  return {
    source,
    root,
    meta,
    patched: original !== source,
    note: repairNote(source, result), // null when it parsed cleanly
    components: used(root),
    pet,
    petShort: !!pet && pet.text.length > 0 && pet.text.length <= PET_MAX_CHARS && words <= PET_MAX_WORDS,
    petLower: !!pet && pet.text === pet.text.toLowerCase(),
  };
}

module.exports = { finishAnswer, checkAnswer, PET_MAX_CHARS, PET_MAX_WORDS };
