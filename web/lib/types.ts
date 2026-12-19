export type Mode = 'need' | 'going'
export type LatLng = { lat: number; lng: number }
export type Place = LatLng & { label: string }
/** [lng, lat], the order GeoJSON and the map use. */
export type Line = [number, number][]
export type Gender = 'female' | 'male' | 'other'
export type Vehicle = 'bike' | 'car'
export type Flex = 0 | 15 | 30 | 60
export type Cost = { type: 'free' | 'split' | 'fixed'; amount?: number }

export type Prefs = {
  gender: 'women' | 'men' | 'any'
  verifiedOnly: boolean
  sameUni?: boolean
  cost: Cost
}

export type Person = {
  id: string
  name: string
  gender?: Gender | null
  verified: boolean
  uni?: string
  bio: string
  rides: number
  demo?: boolean // an invented person from the seed
  guest?: boolean // somebody trying the app with a guest account
  thumbsUp?: number // percent. Missing until somebody has rated them.
}

export type Post = {
  id: string
  userId: string
  mode: Mode
  from: Place
  to: Place
  time: string // ISO
  flexMin: Flex
  repeatDays?: number[] // 0 = Sunday
  vehicle?: Vehicle // going only
  seats: number
  seatsLeft?: number // going only, from the backend
  prefs: Prefs
  notes?: string
  status: 'live' | 'paused' | 'expired'
  route: Line
}

/** Somebody else's post, with who they are. */
export type Other = { person: Person; post: Post }
export type Match = Other & { score: number; overlapKm: number; timeGapMin: number; pickupM: number; overlap: Line }

export type ConnStatus = 'sent' | 'received' | 'connected' | 'scheduled' | 'live' | 'done' | 'declined'
export type Connection = {
  id: string
  /** Riders who share one of your trips share its room, so they get one group chat. */
  room: string
  mine: Post
  other: Other
  status: ConnStatus
  pickup?: Place
  time: string
  youConfirmed?: boolean
  theyConfirmed?: boolean
  arrival?: 'here' | 'late'
  rating?: { up: boolean; tags: string[] }
  /** What they said about riding with you. */
  theirs?: 'up' | 'down'
  /** The "starting now" notice was sent. */
  started?: boolean
  /** Only from the backend. The link is /share/<token>, the location is the driver's while the ride is live. */
  shareToken?: string
  driverLocation?: LatLng
  driverLocationAt?: string
  /** A demo driver is on the way: seconds since they left, and how long the sped-up drive takes. */
  demoDrive?: DemoDrive
}
export type DemoDrive = { elapsed: number; total: number }

/** What somebody with the share link sees. */
export type SharedRide = {
  room: string
  status: 'scheduled' | 'live' | 'done'
  time: string
  vehicle?: Vehicle
  driver: string
  driverVerified?: boolean
  rider: string
  from: string
  to: string
  pickup?: string
  driverLocation?: LatLng
  driverLocationAt?: string
  demo?: boolean
  route: Line
}

export type Message = {
  id: string
  room: string
  from: string // person id, 'me' or 'system'
  at: number
  text: string
  kind?: 'pickup' | 'confirm'
  place?: Place
}

export type Notice = {
  id: string
  at: number
  kind: 'match' | 'request' | 'accepted' | 'message' | 'reminder' | 'starting' | 'rate'
  text: string
  read: boolean
  open?: PanelRef
}

export type PanelRef = { kind: 'person'; id: string } | { kind: 'chat'; id: string } | { kind: 'track'; id: string }

/** What sharing rides has saved, named as `my_impact()` returns it. */
export type Impact = { points: number; rides_taken: number; riders_helped: number; km_shared: number; pkr_saved: number; co2_kg_saved: number }
export type Leader = Pick<Person, 'id' | 'name' | 'verified' | 'uni'> & { points: number; me?: boolean }
export type Community = { rides_shared: number; km_shared: number; pkr_saved: number; co2_kg_saved: number }

export type Profile = {
  guest?: boolean
  name: string
  gender: Gender | null
  bio: string
  email: string
  emailStatus: 'none' | 'pending' | 'verified'
  uni: string
  phone: string
  phoneStatus: 'none' | 'pending' | 'verified'
  prefs: Prefs
  places: Place[]
  emergency: { name: string; phone: string }
}
