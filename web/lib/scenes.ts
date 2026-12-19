// All landing-page copy and positions live here, so text can change without touching 3D code.

/** World units between scroll 0 and scroll 1. */
export const ROAD_LENGTH = 300
export const ROAD_WIDTH = 6
/** How far ahead of the camera a sign stands when its scene is "current". */
export const SIGN_AHEAD = 10

export type FeatureId = 'need' | 'going' | 'again'
export type Side = 'left' | 'right'

export type Scene = {
  id: string
  at: number
  label: string
  sign?: { side: Side; text: string; feature?: FeatureId }
}

export const SCENES: Scene[] = [
  { id: 'start', at: 0, label: 'Start' },
  { id: 'alone', at: 0.08, label: 'Alone', sign: { side: 'left', text: 'Same road. Every day. Alone.' } },
  { id: 'others', at: 0.2, label: 'Others', sign: { side: 'right', text: 'Turns out, others go your way too.' } },
  { id: 'match', at: 0.32, label: 'Match', sign: { side: 'left', text: 'Same route. Same time. Matched.' } },
  { id: 'need', at: 0.45, label: 'Need a ride', sign: { side: 'right', text: 'Need a ride', feature: 'need' } },
  { id: 'going', at: 0.55, label: "I'm going", sign: { side: 'left', text: "I'm going", feature: 'going' } },
  { id: 'chat', at: 0.65, label: 'Connect & chat', sign: { side: 'right', text: "Connect first. Then see each other's plan. Then chat." } },
  { id: 'again', at: 0.77, label: 'Ride again', sign: { side: 'left', text: 'Ride again', feature: 'again' } },
  { id: 'anywhere', at: 0.88, label: 'Anywhere' },
  { id: 'arrival', at: 1, label: 'Arrival' },
]

export const FEATURES: Record<FeatureId, { title: string; copy: string; detail: string }> = {
  need: {
    title: 'Need a ride',
    copy: "Post where you're going, when, and who you'd ride with.",
    detail: 'Your request shows up for people already heading that way. You choose who to connect with.',
  },
  going: {
    title: "I'm going",
    copy: 'Got a bike or car? Share your seats and your route.',
    detail: "You're making the trip anyway. Post it once, and riders along your route can ask for a seat.",
  },
  again: {
    title: 'Ride again',
    copy: 'Found your people? Schedule the next ride together.',
    detail: 'Keep the people you ride well with, and plan the next trip without starting over.',
  },
}
export const FEATURE_ORDER: FeatureId[] = ['need', 'going', 'again']

export const JUNCTION = ['Block → Block', 'Home → Campus', 'City → City']

export const CHAT = [
  { text: 'pickup at the main gate?', mine: false },
  { text: '5 min 👍', mine: true },
]

export type RiderKind = 'roadside' | 'match' | 'crew'
export type RiderData = { id: string; name: string; to: string; time: string; kind: RiderKind; at: number; ahead: number; x: number }

/** `at` + `ahead` place a rider on the road; `x` is metres from the centre line. */
export const RIDERS: RiderData[] = [
  { id: 'hamza', name: 'Hamza', to: 'Campus', time: '8:15', kind: 'roadside', at: 0.2, ahead: 9, x: -4.3 },
  { id: 'sara', name: 'Sara', to: 'Campus', time: '8:20', kind: 'roadside', at: 0.2, ahead: 13, x: -7.4 },
  { id: 'bilal', name: 'Bilal', to: 'Office', time: '8:30', kind: 'roadside', at: 0.2, ahead: 17, x: -4.4 },
  { id: 'noor', name: 'Noor', to: 'Block C', time: '8:10', kind: 'roadside', at: 0.2, ahead: 21, x: 4.4 },
  { id: 'zain', name: 'Zain', to: 'Campus', time: '8:15', kind: 'match', at: 0.32, ahead: 11, x: 4.6 },
  { id: 'mina', name: 'Mina', to: 'Campus', time: '8:15', kind: 'match', at: 0.32, ahead: 15, x: 5.6 },
  { id: 'omar', name: 'Omar', to: 'Campus', time: '8:20', kind: 'match', at: 0.32, ahead: 17, x: -5 },
  { id: 'hira', name: 'Hira', to: 'Home', time: '5:30', kind: 'roadside', at: 0.45, ahead: 13, x: -4.8 },
  { id: 'ali', name: 'Ali', to: 'Office', time: '9:00', kind: 'roadside', at: 0.55, ahead: 14, x: 4.8 },
  { id: 'crew1', name: 'Hamza', to: 'Campus', time: 'Mon', kind: 'crew', at: 0.77, ahead: 13, x: -0.2 },
  { id: 'crew2', name: 'Sara', to: 'Campus', time: 'Mon', kind: 'crew', at: 0.77, ahead: 14.5, x: 1.2 },
  { id: 'crew3', name: 'Zain', to: 'Campus', time: 'Mon', kind: 'crew', at: 0.77, ahead: 13, x: 2.6 },
]
export const BASE_GOING_YOUR_WAY = 4

/** World z of a point `ahead` metres in front of the camera at scroll `at`. */
export const roadZ = (at: number, ahead = 0) => -(at * ROAD_LENGTH + ahead)

export const JUNCTION_Z = roadZ(0.88, 13)
export const ROAD_END_Z = roadZ(1, 15)

export const sceneIndexAt = (p: number) => {
  let i = 0
  for (let k = 0; k < SCENES.length; k++) if (p >= SCENES[k].at - 0.045) i = k
  return i
}
