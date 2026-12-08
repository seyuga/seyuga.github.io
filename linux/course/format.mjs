export const step = (id, task, check, hints, solution) =>
  ({id, task, check, hints: hints.split(' | '), solution: Array.isArray(solution) ? solution : [solution]});
export const fact = (kind, fields = {}) => ({type: 'fact', kind, fields});
export const hasItem = value => ({includes: value});
export const sameItems = (...values) => ({items: values});
export const fs = (path, properties) => ({type: 'file', path, ...properties});
export const absent = path => ({type: 'absent', path});
export const cwd = path => ({type: 'cwd', path});
export const answer = (correct, ...alternatives) => ({type: 'answer', correct, alternatives});
export const all = (...checks) => ({type: 'all', checks});
export const scenario = (context, seed, ...steps) => ({context, seed, steps});
export const lesson = (id, title, outcome, theory, example, use, train, review, extra = {}) =>
  ({id, title, revision: 1, outcome, theory, example, use, train, review, minutes: 6, ...extra});
