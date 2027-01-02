import { createMap } from '../public/journal-map.mjs'

// A hand-drawn practice page. Only the two switch assignments vary by session.
export function tutorialJournal(world) {
  if (world.rooms.length !== 4 || !world.rooms[1].goal) throw new TypeError('Expected the tutorial world')
  const map = createMap()
  // Stagger the two rows slightly to keep the outward and return arrows apart.
  const start = map.addRoom(0, 0)
  const goal = map.addRoom(-312, -12)
  const library = map.addRoom(192, 360)
  const lounge = map.addRoom(-144, 348, 'cross')
  const top = map.addDoor(start, 'top')
  const right = map.addDoor(start, 'right')
  const left = map.addDoor(start, 'left')
  const phoneDoor = map.addDoor(goal, 'top')
  const libraryDoor = map.addDoor(library, 'top')
  const loungeDoor = map.addDoor(lounge, 'top')

  function mark(from, to, condition) {
    map.setCondition(map.connect(from, to), condition)
  }
  function appliance(door, pin) {
    const gate = world.gates.get(0).find(g => g.door === door)
    const item = world.origins.find(o => o.id === gate.item)
    const id = map.addObject(start, item.kind)
    map.setObjectState(id, item.on ? 'on' : 'off')
    mark(id, pin, gate.openWhen ? 'on' : 'off')
  }

  // Group writing supplies, place switches next to the doors they unlock,
  // and draw the spare alarm clock beside the cabinet that holds it.
  for (const kind of ['board', 'chalk', 'notebook', 'clock']) map.addObject(start, kind)
  appliance('0-2', left)
  map.addObject(start, 'radio')
  map.addObject(start, 'spray')
  appliance('0-1', right)
  for (const kind of ['cabinet', 'clock', 'mobile', 'chair']) map.addObject(start, kind)
  map.addObject(goal, 'phone')
  for (const kind of ['cabinet', 'notebook', 'lamp', 'chalk', 'spray', 'chair', 'board'])
    map.addObject(library, kind)
  for (const kind of ['fridge', 'radio', 'chair']) map.addObject(lounge, kind)

  // The same north door in room 03 leads to 04 in the past and 01 in the present.
  mark(phoneDoor, top, 'present')
  mark(top, phoneDoor, 'present')
  mark(right, libraryDoor, 'past')
  mark(libraryDoor, right, 'present')
  mark(libraryDoor, loungeDoor, 'past')
  mark(loungeDoor, libraryDoor, 'present')
  mark(left, loungeDoor, 'present')
  return { id: 'tutorial-guide', name: '탐사원 서윤', map: map.data }
}
