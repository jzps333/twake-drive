const MAX_PARALLEL_MOVES = 5

// Shared by the whole page: a later request must not overtake an earlier one.
const waiting = []
let running = 0

/**
 * Starts requests in order and a few at a time: the Stack answers 503 when it
 * gets too many at once. It takes the moves, the restores that undo them, and
 * what must not overtake them: trashing files and leaving a shared drive.
 * `moveEntry` must not wait for another `startMoves`: it would hold the slot the
 * other one needs.
 * @param {Array} entries - Entries to move, restore, trash or leave
 * @param {(entry: object, index: number) => Promise} moveEntry - Sends the request of one entry
 * @returns {Promise[]} - One promise per entry, in the order of the entries
 */
export const startMoves = (entries, moveEntry) =>
  entries.map(async (entry, index) => {
    if (running < MAX_PARALLEL_MOVES) running++
    else await new Promise(resolve => waiting.push(resolve))

    try {
      return await moveEntry(entry, index)
    } finally {
      // The next move takes over the slot, so `running` only drops at the end.
      if (waiting.length > 0) waiting.shift()()
      else running--
    }
  })
