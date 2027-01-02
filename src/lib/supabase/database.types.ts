// Types for the tables and functions in supabase/migrations.
// Written by hand in the shape `supabase gen types typescript` produces;
// regenerate with `npx supabase gen types typescript --local` once a local
// stack is running, and keep the file in step with new migrations.
import type { AiSign } from '#lib/listings/ai-signs.ts';
import type { JobRunRow } from '#lib/job-runs.ts';
import type { Tape } from '#lib/moving-day.ts';
import type { Facing } from '#lib/sun.ts';
import type { Outside } from '#lib/outside.ts';
import type { MapFeature } from '#lib/surroundings.ts';

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Language = 'sv' | 'en';

/** Why someone is no longer in a household: shown on /onboarding (spec 7.1). */
export type LeftHouseholdReason = 'removed' | 'left' | 'deleted';

export type ListingType = 'apartment' | 'house' | 'room' | 'other';
export type ContractType = 'first_hand' | 'second_hand' | 'unknown';
/** A step of the check before signing that a member ticks (spec 7.3). */
export type SigningStep = 'seen' | 'landlord' | 'sublet' | 'contract';
export type FetchedSourceName =
	| 'qasa'
	| 'simrishamns_bostader'
	| 'mkb_fastighets_ab'
	| 'hkm'
	| 'stangastaden'
	| 'stena_fastigheter'
	| 'thule_fastigheter'
	| 'telge_bostader'
	| 'sollentunahem'
	| 'sveafastigheter'
	| 'balder'
	| 'bostadsformedlingen_stockholm'
	| 'boio';
export type ListingSourceName = 'manual' | 'facebook' | FetchedSourceName;
/** Own places (work, school, family, other) and default places (spec 7.8). */
export type PlaceCategory =
	'work' | 'school' | 'family' | 'other' | 'grocery' | 'health' | 'centre' | 'bus';
export type TravelMode = 'walking' | 'cycling' | 'driving' | 'transit';

/** The daily digest (spec 7.4): none, instead of alerts, or next to them. */
export type DigestMode = 'off' | 'only' | 'with_alerts';

/** What a member is told of the other member's status changes (spec 7.4). */
export type StatusChangesMode = 'all' | 'important' | 'off';
export type LandlordSuggestionStatus = 'pending' | 'added' | 'declined';

/** An admin's answer to whether a landlord has a queue of its own (spec 7.14). */
export type LandlordQueue = 'yes' | 'no' | 'unknown';

/** One pending entry of public.admin_landlord_suggestions(). */
export type AdminLandlordSuggestion = {
	id: string;
	name: string;
	municipality: string;
	website: string | null;
	created_at: string;
	/** The suggesting household's name. */
	household: string;
};
/** Status of a listing in the household's search (spec 7.3); no status row means 'new'. */
export type ListingStatusName =
	'new' | 'saved' | 'applied' | 'viewing_booked' | 'offered' | 'rejected' | 'declined' | 'signed';

/** The listing columns a member may set when adding or editing a listing by hand. */
export type ListingFields = {
	title?: string | null;
	description?: string | null;
	address?: string | null;
	area?: string | null;
	lat?: number | null;
	lng?: number | null;
	type?: ListingType;
	rooms?: number | null;
	size_m2?: number | null;
	rent_sek?: number | null;
	utilities_sek?: number | null;
	balcony?: boolean | null;
	garden?: boolean | null;
	build_year?: number | null;
	renovation_year?: number | null;
	available_from?: string | null;
	available_to?: string | null;
	closes_at?: string | null;
	contract_type?: ContractType;
	furnished?: boolean | null;
};

/** Employment types a finance profile can hold (spec 7.5). */
export type EmploymentType =
	| 'permanent'
	| 'probationary'
	| 'fixed_term'
	| 'hourly'
	| 'self_employed'
	| 'student'
	| 'retired'
	| 'other';

/** The finance profile columns a member may set (spec 7.5). */
export type FinanceFields = {
	employer?: string | null;
	position?: string | null;
	employment_type?: EmploymentType | null;
	employment_start?: string | null;
	monthly_income?: number | null;
	savings?: number | null;
	current_housing?: string | null;
	reference_info?: string | null;
	pets?: string | null;
	smoking?: boolean | null;
} & FormFields;

/** What only landlords' own application forms ask for (spec 7.20); never in the summary. */
export type FormFields = {
	first_name?: string | null;
	last_name?: string | null;
	home_address?: string | null;
	home_postal_code?: string | null;
	home_city?: string | null;
	current_landlord?: string | null;
	landlord_contact?: string | null;
	employer_contact?: string | null;
};

export type FinanceProfileRow = Required<FinanceFields> & {
	user_id: string;
	household_id: string;
	updated_by: string | null;
	updated_at: string;
};

/** Field groups a landlord summary can include (spec 7.5). */
export type SummaryField =
	| 'names'
	| 'employment'
	| 'income'
	| 'ratio'
	| 'savings'
	| 'savings_range'
	| 'housing'
	| 'references'
	| 'pets_smoking'
	| 'intro'
	| 'documents'
	| 'contact'
	| 'photo'
	| 'household_size'
	| 'move_in'
	| 'guarantor';

/** A document landlords usually ask for, on the "ready to apply" checklist (spec 7.5). */
export type ApplicationItem =
	| 'id'
	| 'employment_certificate'
	| 'income_proof'
	| 'references'
	| 'credit_check'
	| 'previous_landlord';

/** Whether a member has one document ready. The document itself is never stored. */
export type ApplicationCheckRow = {
	household_id: string;
	user_id: string;
	item: ApplicationItem;
	ready: boolean;
	/** When the member got the document. */
	ready_on: string | null;
	note: string | null;
	updated_by: string | null;
	updated_at: string;
};

/** A document marked ready, as the summary lists it: name and date only. */
export type SummaryDocumentEntry = { item: ApplicationItem; ready_on?: string };

/** Savings as a range in SEK; a null upper bound means "and above". */
export type SavingsBand = [number, number | null];

/** One member in a summary; keys of fields that were not chosen are absent. */
export type SummaryMember = {
	name?: string;
	/** The `photo` group: a JPEG as base64. */
	photo?: string;
	/** The `contact` group: the member's phone number, and the email when they chose. */
	phone?: string;
	email?: string;
	employer?: string;
	position?: string;
	employment_type?: EmploymentType;
	employment_start?: string;
	monthly_income?: number;
	savings?: number;
	savings_band?: SavingsBand;
	current_housing?: string;
	reference_info?: string;
	pets?: string;
	smoking?: boolean;
	/** The documents marked ready, in checklist order (the `documents` group). */
	documents?: SummaryDocumentEntry[];
};

/** What preview_summary() and shared_summary() return: only the chosen fields. */
export type SummaryPayload = {
	fields: SummaryField[];
	household?: string;
	introduction?: string;
	/** One photo of both members (the `photo` group), base64; the members then have none. */
	photo?: string;
	combined_income?: number;
	rent_sek?: number;
	rent_to_income?: number;
	combined_savings?: number;
	combined_savings_band?: SavingsBand;
	/** The `household_size` group. */
	adults?: number;
	children?: number;
	/** The `move_in` group: the later of the members' target move-in dates. */
	move_in?: string;
	/** The `guarantor` group, only when the household has one. Never who it is. */
	guarantor?: true;
	members: SummaryMember[];
};

export type SharedSummaryPayload = SummaryPayload & { language: Language; expires_at: string };

/** What of the ad one home's shared page can show (shortlist.parts). */
export type HomePart = 'photos' | 'facts' | 'description' | 'ad';

/** What shared_shortlist() returns: these fields of a home, never more. */
export type SharedShortlistHome = {
	address: string | null;
	area: string | null;
	type: ListingType;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	available_from: string | null;
	gone: boolean;
	image: string | null;
	url: string | null;
	/** Only on the page of one home (share_home()). */
	whole?: SharedWholeHome;
};

/** The rest of the ad, on the page of one home: these fields, never more. */
export type SharedWholeHome = {
	/** What of the ad the link shows. */
	parts: HomePart[];
	/** The household's own photos and notes, those picked for the link. */
	own_photos: string[];
	notes: string[];
	images: string[];
	/** Null for a home entered or pasted by a member. */
	description: string | null;
	contract_type: ContractType;
	available_to: string | null;
	closes_at: string | null;
	utilities_sek: number | null;
	furnished: boolean | null;
	balcony: boolean | null;
	garden: boolean | null;
	build_year: number | null;
	renovation_year: number | null;
};

export type SharedShortlistPayload = {
	name: string;
	greeting: string | null;
	language: Language;
	expires_at: string;
	homes: SharedShortlistHome[];
};

/** A home in 3D as a link shows it (private.model_payload()): these fields, never more. */
/** A time as the recap tells it: the day of the move, counted from its first, and the clock. */
/** `when` tells the days of the move from those before and after it. */
export type RecapTime = { day: number; time: string; when: 'before' | 'move' | 'after' };
export type RecapPhoto = { id: string } & (RecapTime | { day: null; time: null; when: null });
/** Only of what was ticked; null when too few ticks stand behind it. */
export type RecapNumbers = {
	boxes: number | null;
	rooms: number | null;
	pieces: number | null;
	minutes: number | null;
	first: RecapTime | null;
	half: RecapTime | null;
	last: RecapTime | null;
};
export type SharedMoveRecap = {
	language: Language;
	greeting: string | null;
	expires_at: string;
	photos: RecapPhoto[];
	cover: string | null;
	numbers: RecapNumbers | null;
};

export type SharedModelHome = {
	/** Null when only what is measured gives the scale. */
	scale: { ax: number; ay: number; bx: number; by: number; length_cm: number } | null;
	measures: {
		room: string;
		x: number | null;
		y: number | null;
		width_cm: number | null;
		length_cm: number | null;
		height_cm: number | null;
		width_ok: boolean;
		length_ok: boolean;
	}[];
	rooms: Json;
	/** `width_cm` is there when the household has measured the door. */
	doors: { x: number; y: number; width_cm?: number }[];
	wardrobes: Json;
	windows: { x1: number; y1: number; x2: number; y2: number }[];
	/** All of it is as on the landlord's drawing, and is to be shown left to right. */
	mirrored: boolean;
	furniture: {
		name: string;
		width_cm: number;
		depth_cm: number;
		/** When a member has written it. */
		height_cm?: number;
		x: number;
		y: number;
		turn: number;
	}[];
	materials: Json;
	materials_read: Json;
};

export type SharedModelPayload = {
	name: string;
	greeting: string | null;
	language: Language;
	expires_at: string;
	ratio: number;
	/** The ad's address, when the member chose to show it. */
	ad: string | null;
	model: SharedModelHome | null;
};

/** Where things go, as a link for helpers shows it (private.helper_payload()): never more. */
export type HelperPayload = {
	boxes: { number: number; room: string | null; fragile: boolean; heavy: boolean }[];
	/** The rooms that boxes go to. */
	rooms: { name: string; letter: string; tape: Tape | null }[];
	plans: {
		/** The drawing's width over its height; null when it is not known. */
		ratio: number | null;
		/** The middle of the front door, when the household has said which one it is. */
		front: { x: number; y: number } | null;
		/** To be shown left to right. */
		mirrored: boolean;
		rooms: Json;
		furniture: { name: string; x: number; y: number }[];
	}[];
};

/** What friends are asked to help with in a move (spec 7.19). */
export type MovePartKind = 'out' | 'trip' | 'in' | 'clean' | 'other';
export type MovePartFields = {
	kind: MovePartKind;
	/** The household's own words; null shows the kind's. Always there for 'other'. */
	name: string | null;
	day: string;
	/** "09:00", with seconds as the database gives it. */
	starts_at: string | null;
	ends_at: string | null;
	town: string | null;
	floor: number | null;
	/** Null when nobody has said. */
	lift: boolean | null;
	/** How many friends it takes. */
	needed: number | null;
};
/** Where a part is, which friends see only as the invite's settings say. */
export type MovePartPlace = { street: string | null; parking: string | null };

/** What the invite shows, and when (spec 7.19): a number is days before the move. */
export type InviteShowFrom = 'now' | '14' | '7' | '3' | '1' | 'never';
export type InviteSettings = {
	show_times: InviteShowFrom;
	show_addresses: InviteShowFrom;
	addresses_to: 'coming' | 'everyone';
	show_names: boolean;
	keep_days: 3 | 14 | 30;
	/** Whether friends can send photos, from the first day of the move. */
	photos: boolean;
};

/** The invite as a friend sees it (private.invite_payload()): what does not show yet is not in it. */
export type InvitePayload = {
	/** Whether those who have agreed to it are named to everyone with the link. */
	names: boolean;
	keep_days: number;
	/** What is heavy to carry, as the household calls it. */
	heavy: string[];
	/** `stays`: of those who come only part of the time, while the times show. */
	parts: (MovePartPayload & { coming: number; who: string[]; stays: MoveStay[] })[];
};
/** A job in a part that a friend comes to. `who` names the others, if they and the household agree. */
export type MoveJob = {
	id: string;
	name: string;
	note: string | null;
	needed: number;
	mine: boolean;
	taken: number;
	who: string[];
};
/** What a household can ask friends to bring to a move. */
export type MoveThing =
	'car' | 'van' | 'trailer' | 'hand_truck' | 'straps' | 'blankets' | 'drill' | 'cleaning';
/** What a friend is asked for, and what they have said that they bring and eat. */
export type MoveBring = {
	asks: MoveThing[];
	/** They have answered this on the link, also when they bring nothing. */
	said: boolean;
	things: MoveThing[];
	own: string | null;
	/** Null when the household does not ask. */
	food_question: string | null;
	food: string | null;
	/** From the household's list "To buy": theirs, and while the invite is open what is asked for. */
	items: {
		id: string;
		name: string;
		quantity: number | null;
		mine: boolean;
		taken: boolean;
		who: string | null;
	}[];
};
/** When a friend can help with a part, as HH:MM; null for its own start or end. */
export type MoveStay = { from: string | null; until: string | null };
export type MovePartAddress = { street: string; town: string | null; parking: string | null };
/** A stretch of SMHI's forecast, as `town_forecast` keeps it. */
export type ForecastHour = {
	from: string;
	to: string;
	/** Degrees Celsius. */
	temp: number;
	/** Percent, of anything falling at all. */
	chance: number;
	/** Percent of it that is frozen; null when nothing is expected. */
	frozen: number | null;
	/** Metres a second. */
	gust: number;
};
/** The weather on the day of a part (private.part_forecast()): `from` and `to` are hours from midnight. */
export type PartForecast = {
	town: string;
	made_at: string;
	hours: (Omit<ForecastHour, 'from' | 'to'> & { from: number; to: number })[];
};
type MovePartPayload = MovePartFields & {
	id: string;
	/** None in a page kept since before, and null more than ten days ahead. */
	forecast?: PartForecast | null;
	/** Only a trip's: the towns of moving out and moving in. */
	from?: string | null;
	to?: string | null;
	/** The day the times show, when there are some that don't yet. */
	times_from: string | null;
	/** There is a time that the household does not show. */
	time_unsaid: boolean;
	/** A trip has up to two: where it starts and where it ends. Empty until they show. */
	addresses: MovePartAddress[];
	/** The day they show, when that is ahead. */
	addresses_from: string | null;
	/** They show, or will, only to those who have said yes to the part. */
	addresses_if_coming: boolean;
};

/** What a browser has answered (public.my_move_answer()). */
export type MoveAnswer = {
	name: string;
	note: string | null;
	declined: boolean;
	/** They have agreed to be named to others with the link. */
	named: boolean;
	/** How many days after the last part this answer is kept. */
	keep_days: number;
	/** None in a page kept since before. */
	bring?: MoveBring;
	/** Where the van is, on the day, to those who see the address. */
	van?: string | null;
	/** `was` is when it was as they said yes, if it has been moved since. */
	parts: (MovePartPayload & {
		was: Pick<MovePartFields, 'day' | 'starts_at'> | null;
		/** Only when it is not the whole part. */
		stay: MoveStay | null;
		/** Whether they can say now that they are late, and when they have said they come. None in a page kept since before. */
		late?: { open: boolean; to: string | null };
		/** Theirs, and while the invite is open those they can take. None in a page kept since before. */
		jobs?: MoveJob[];
	})[];
};

/** One entry of public.pending_helper_answers(): a member, and the answers they have not been told about. */
export type PendingHelperAnswers = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	plan_id: string;
	listing_id: string;
	told_until: string | null;
	/** When the newest of the answers came. */
	until: string;
	answers: {
		name: string;
		declined: boolean;
		jobs: string[];
		/** They have not answered anew, only changed what they do (`jobs_new`) or bring (`bring_new`). */
		jobs_only: boolean;
		jobs_new: boolean;
		bring_new: boolean;
		things: MoveThing[];
		own: string | null;
		items: string[];
		parts: (Pick<MovePartFields, 'kind' | 'name' | 'starts_at' | 'ends_at'> & {
			stay: MoveStay | null;
		})[];
	}[];
};

/** One entry of public.pending_address_notices(): friends can see the addresses since that day. */
export type PendingAddressNotice = Omit<
	PendingHelperAnswers,
	'told_until' | 'until' | 'answers'
> & {
	told: string | null;
	shown_on: string;
	to: InviteSettings['addresses_to'];
};

/** One entry of public.pending_move_eves(): friends help tomorrow, and how many they are. */
export type PendingMoveEve = Omit<PendingHelperAnswers, 'told_until' | 'until' | 'answers'> & {
	told: string | null;
	day: string;
	coming: number;
	/** Who said yes to another day, and has not said whether this one suits. */
	unsaid: number;
};

/** One entry of public.pending_move_weather(): the move begins in two days, and its weather. */
export type PendingMoveWeather = Omit<PendingHelperAnswers, 'told_until' | 'until' | 'answers'> & {
	told: string | null;
	day: string;
	/** Some friends come, and the invite has a link that works. */
	friends: boolean;
	parts: (Pick<MovePartFields, 'kind' | 'name' | 'day' | 'starts_at' | 'ends_at'> & {
		forecast: PartForecast;
	})[];
};

/** One entry of public.pending_photo_notices(): the move is over, and photos wait. */
export type PendingPhotoNotice = Omit<PendingHelperAnswers, 'told_until' | 'until' | 'answers'> & {
	told: string | null;
	day: string;
	count: number;
};

/** One entry of public.pending_cost_names(): friends are owed money, and their names are deleted soon. */
export type PendingCostNames = Omit<PendingHelperAnswers, 'told_until' | 'until' | 'answers'> & {
	told: string | null;
	/** The last day the names are kept. */
	day: string;
	friends: { name: string; amount: number }[];
};

export type MoveCostKind =
	| 'first_rent'
	| 'deposit'
	| 'double_rent'
	| 'movers'
	| 'things'
	| 'cleaning'
	| 'custom'
	| 'old_deposit';

/** One entry of public.pending_move_lates(): who is late today, or comes in time after all. */
export type PendingMoveLate = Omit<PendingHelperAnswers, 'answers'> & {
	/** Somebody is to be there within three hours: quiet hours do not hold it. */
	soon: boolean;
	lates: {
		name: string;
		/** Null: in time after all. */
		to: string | null;
		kind: MovePartKind;
		part: string | null;
	}[];
};

/** One account without a household (public.admin_accounts()). */
export type AdminAccount = {
	id: string;
	email: string;
	display_name: string | null;
	created_at: string;
	onboarded_at: string | null;
	left_household_name: string | null;
	left_household_reason: LeftHouseholdReason | null;
	left_household_at: string | null;
};

/** An invitation the signed-in user can answer (public.my_household_invitation()). */
export type HouseholdInvitationToMe = {
	id: string;
	household_name: string;
	invited_by_name: string | null;
	/** The user is alone in their household: accepting deletes it. */
	deletes_household: boolean;
};

/**
 * A waiting invitation (public.admin_invitations(), issue #116): an open
 * invitation row, one that someone with a household of their own answers in
 * the app ('asked'), or a member whose account was created by the invitation
 * and has never signed in.
 */
export type AdminInvitation = {
	household_id: string;
	email: string;
	kind: 'invitation' | 'asked' | 'account';
	user_id: string | null;
	/** When the latest invitation email went out. */
	sent_at: string;
};

/** One admin (public.admin_admins(), issue #115). */
export type AdminUser = {
	user_id: string;
	email: string;
	display_name: string | null;
	created_at: string;
	is_self: boolean;
};

/** What an admin can do that is logged (admin_action.action, issue #122). */
export type AdminActionName =
	| 'create_household'
	| 'remove_household'
	| 'cancel_invitation'
	| 'add_search_area'
	| 'update_search_area'
	| 'remove_search_area'
	| 'add_landlord'
	| 'update_landlord'
	| 'remove_landlord'
	| 'add_suggested_landlord'
	| 'decline_landlord_suggestion'
	| 'remove_listing'
	| 'restore_listing'
	| 'split_listing'
	| 'correct_listing'
	| 'undo_listing_correction'
	| 'add_admin'
	| 'remove_admin'
	| 'pause_source'
	| 'resume_source'
	| 'set_ai_enabled';

/** One logged admin action (public.admin_actions(), issue #122). */
export type AdminAction = {
	id: string;
	created_at: string;
	action: AdminActionName;
	/** Null when the admin's account is deleted. */
	admin_name: string | null;
	target_id: string | null;
	/** The target's name now; null when it is gone or has none. */
	target_name: string | null;
	/** The household a search area belongs to, while it exists. */
	household_name: string | null;
	details: { enabled?: boolean; result?: string; household_id?: string };
};

/** One household as the admin page sees it (public.admin_overview()). */
export type AdminHousehold = {
	id: string;
	name: string;
	created_at: string;
	members: { email: string; display_name: string | null; admin: boolean }[];
	invitations: { email: string; created_at: string }[];
	areas: Pick<
		SearchAreaRow,
		'id' | 'name' | 'center_lat' | 'center_lng' | 'qasa_area' | 'landlords' | 'town_id'
	>[];
	listings: number;
	last_listing_at: string | null;
};

/** What the database knows about its setup (public.admin_health()). */
export type AdminDatabaseHealth = {
	/** Versions recorded by the Supabase CLI; null when that table does not exist. */
	migrations: string[] | null;
	cron_jobs: { id: number; name: string | null; schedule: string; active: boolean }[];
	cron_runs: {
		job_id: number;
		status: string | null;
		message: string | null;
		start_time: string | null;
		end_time: string | null;
	}[];
	http_responses: {
		status_code: number | null;
		timed_out: boolean | null;
		error: string | null;
		created: string;
	}[];
};

/** What a key's owner may fill in (`autofill_data()`, spec 7.20). The owner is the first member. */
export type AutofillMember = Required<
	Omit<FinanceFields, 'savings' | 'current_housing' | 'reference_info'>
> & { display_name: string | null; email: string; phone: string | null };

export type AutofillData = {
	language: Language;
	household: {
		adults: number;
		children: number;
		intro: string | null;
		move_in: string | null;
	} | null;
	members: AutofillMember[];
};

type MoveItemFields = {
	quantity?: number | null;
	price?: number | null;
	sold_for?: number | null;
	link?: string | null;
	room?: string | null;
	needed?: 'before' | 'first_night' | 'later' | null;
	how?: 'sell' | 'give' | 'throw' | null;
	assignee_id?: string | null;
	note?: string | null;
	from_friends?: boolean;
};

export type Database = {
	public: {
		Tables: {
			household: {
				Row: {
					id: string;
					name: string;
					created_by: string | null;
					created_at: string;
					/** A short introduction for landlords (spec 7.5). */
					summary_intro: string | null;
					/** How many will live in the home (spec 7.5); null adults counts the members. */
					adults: number | null;
					children: number;
					/** Whether someone guarantees the rent (spec 7.5); never who. */
					has_guarantor: boolean;
					/** Monthly cost estimates (spec 7.2): SEK per m² and month. */
					cost_electricity_per_m2: number;
					cost_heating_per_m2: number;
					/** SEK per month. */
					cost_water_month: number;
					cost_internet_month: number;
					cost_other_month: number;
					/** The rent-to-income rule: income at least this many times the rent (spec 7.5). */
					income_multiple: number;
					/** Move-in estimates (spec 7.5): monthly rents of deposit when a listing doesn't say, SEK once. */
					move_in_deposit_months: number;
					move_in_moving_help: number;
					move_in_other: number;
					/** When a search area was last added, changed or removed (spec 7.10). */
					areas_changed_at: string | null;
					/** When a fetch for the household's areas last started. */
					areas_fetched_at: string | null;
					/** The default summary options (spec 7.5); null until saved. */
					summary_fields: SummaryField[] | null;
					summary_language: Language | null;
				};
				Insert: never;
				Update: {
					name?: string;
					summary_intro?: string | null;
					adults?: number | null;
					children?: number;
					has_guarantor?: boolean;
					cost_electricity_per_m2?: number;
					cost_heating_per_m2?: number;
					cost_water_month?: number;
					cost_internet_month?: number;
					cost_other_month?: number;
					income_multiple?: number;
					move_in_deposit_months?: number;
					move_in_moving_help?: number;
					move_in_other?: number;
					summary_fields?: SummaryField[] | null;
					summary_language?: Language | null;
				};
				Relationships: [];
			};
			profile: {
				Row: {
					id: string;
					household_id: string | null;
					email: string;
					display_name: string | null;
					language: Language;
					created_at: string;
					left_household_name: string | null;
					left_household_reason: LeftHouseholdReason | null;
					left_household_at: string | null;
					/** When the member finished the first-run setup wizard; null sends them to /onboarding. */
					onboarded_at: string | null;
					/** The newest changelog entry the member has seen, on any device (spec 7.16). */
					changelog_seen: string | null;
					/** For the landlord summary (spec 7.5), stored compact. */
					phone: string | null;
					share_email: boolean;
				};
				Insert: never;
				Update: {
					phone?: string | null;
					share_email?: boolean;
					display_name?: string | null;
					language?: Language;
					onboarded_at?: string | null;
					changelog_seen?: string | null;
				};
				Relationships: [];
			};
			user_preferences: {
				Row: {
					user_id: string;
					weight_price: number;
					weight_size: number;
					weight_freshness: number;
					weight_condition: number;
					weight_outdoor: number;
					weight_distance: number;
					weight_move_in: number;
					weight_commute: number;
					alert_threshold: number;
					quiet_hours_start: string;
					quiet_hours_end: string;
					time_zone: string;
					target_move_in: string | null;
					second_hand: SecondHandWish;
					second_hand_min_months: number;
					rent_min: number;
					rent_max: number;
					over_budget_pct: number;
					include_utilities: boolean;
					radius_km: number;
					rooms_min: number;
					rooms_max: number;
					reminder_hours_before: number[];
					reminder_saved_days: number;
					/** Days after an application before asking about an answer (spec 7.7); 0: never. */
					reminder_follow_up_days: number;
					/** The commute factor (spec 6): mode, target and maximum minutes, and places (empty: all own places). */
					commute_mode: TravelMode;
					commute_target_min: number;
					commute_max_min: number;
					commute_place_ids: string[];
					/** The daily digest (spec 7.4) and when it is sent, "08:00:00" in the member's time zone. */
					digest_mode: DigestMode;
					digest_time: string;
					/** Set by the database when the member leaves digest-only mode. */
					instant_alerts_from: string | null;
					/** The member said the search is over (spec 7.19): no alerts or digests until turned on again. */
					alerts_paused: boolean;
					/** The signed home for which the member was asked about it. */
					search_asked_listing_id: string | null;
					/** No longer used; dropped in a later release. */
					search_asked_plan_id: string | null;
					/** Told when the other member changes a listing's status or books a viewing (spec 7.4). */
					notify_status_changes: StatusChangesMode;
					/** Told when the other member writes a note (spec 7.4). */
					notify_notes: boolean;
					/** Landlords whose queue the member does not want suggested (spec 7.14). */
					hidden_queue_suggestions: string[];
					/** The member's last message template and language (spec 7.6); null: the defaults. */
					message_template_id: string | null;
					message_language: Language | null;
					updated_at: string;
				};
				Insert: never;
				Update: Partial<Omit<Database['public']['Tables']['user_preferences']['Row'], 'user_id'>>;
				Relationships: [];
			};
			household_invitation: {
				Row: {
					id: string;
					household_id: string;
					email: string;
					invited_by: string | null;
					created_at: string;
					accepted_at: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			listing: {
				Row: {
					id: string;
					household_id: string;
					title: string | null;
					description: string | null;
					address: string | null;
					area: string | null;
					lat: number | null;
					lng: number | null;
					type: ListingType;
					rooms: number | null;
					size_m2: number | null;
					rent_sek: number | null;
					utilities_sek: number | null;
					balcony: boolean | null;
					garden: boolean | null;
					build_year: number | null;
					renovation_year: number | null;
					available_from: string | null;
					available_to: string | null;
					closes_at: string | null;
					contract_type: ContractType;
					furnished: boolean | null;
					first_seen_at: string;
					last_seen_at: string;
					removed_at: string | null;
					created_by: string | null;
					updated_at: string;
					/** First seen when the household's areas changed: never alerted (spec 7.10). */
					alerts_skipped: boolean;
					/** Set when an admin marked it removed; the fetch then never brings it back (issue #121). */
					removed_by_admin_at: string | null;
					/** When a member confirmed closes_at from the landlord's reply; a fetch then keeps it. */
					closes_at_confirmed_at: string | null;
					/** The way the balcony or windows face, picked by a member (spec 7.18). */
					facing: Facing | null;
					/** How many stairs up the home is, as a member said (spec 7.21). */
					floor: number | null;
					/** When a member last said that they keep waiting for an answer (spec 7.7). */
					kept_waiting_at: string | null;
					/** Who said it; null after an undo, or once that account is gone. */
					kept_waiting_by: string | null;
					/** Worked out by a trigger from the position or the area's name (spec 7.2). */
					municipality: string | null;
					/** The position is looked up from the address, not stated by a source (spec 7.8). */
					position_looked_up: boolean;
					/** When a member removed the looked-up position (spec 7.8). */
					position_rejected_at: string | null;
					/** An admin's correction of a fetched home; the fetch keeps it (spec 5). */
					corrected_at: string | null;
					/** The address the source gave when it was corrected. */
					corrected_from: string | null;
					corrected_address: string | null;
					corrected_lat: number | null;
					corrected_lng: number | null;
				};
				Insert: ListingFields & { created_by: string };
				/** The mark goes with a day corrected by hand, on homes entered by hand only. */
				Update: Partial<ListingFields> & { closes_at_confirmed_at?: string | null };
				Relationships: [];
			};
			/** What a source returned for a key at its last fetch (server only, spec 7.10). */
			source_fetch: {
				Row: {
					source: string;
					key: string;
					fetched_at: string;
					listings: Json;
				};
				Insert: {
					source: string;
					key: string;
					fetched_at?: string;
					listings: Json;
				};
				Update: Partial<{ fetched_at: string; listings: Json }>;
				Relationships: [];
			};
			listing_source: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					source: ListingSourceName;
					external_id: string;
					url: string | null;
					posted_at: string | null;
					raw_payload: Json | null;
					created_at: string;
					last_seen_at: string | null;
					removed_at: string | null;
					/** What this source last stated, to tell a change of its own (spec 7.4). */
					stated_rent_sek: number | null;
					stated_available_from: string | null;
					stated_closes_at: string | null;
				};
				Insert: {
					listing_id: string;
					source: 'manual' | 'facebook';
					/** The entry form's one-time token ("form:<uuid>"); random when left out. */
					external_id?: string;
					url?: string | null;
					posted_at?: string | null;
				};
				/** Of a home entered by hand. */
				Update: { source?: 'manual' | 'facebook'; url?: string | null };
				Relationships: [
					{
						foreignKeyName: 'listing_source_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			listing_image: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					url: string;
					position: number;
				};
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'listing_image_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** AI summary of a listing (issue #55); written by the server only. */
			listing_summary: {
				Row: ListingSummaryRow;
				Insert: Omit<ListingSummaryRow, 'created_at'> & { created_at?: string };
				Update: Partial<ListingSummaryRow>;
				Relationships: [
					{
						foreignKeyName: 'listing_summary_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: true;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** AI rating of a home's condition (issue #18); written by the server only. */
			listing_condition: {
				Row: ListingConditionRow;
				Insert: Omit<ListingConditionRow, 'created_at'> & { created_at?: string };
				Update: Partial<ListingConditionRow>;
				Relationships: [
					{
						foreignKeyName: 'listing_condition_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: true;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			search_area: {
				Row: {
					id: string;
					household_id: string;
					name: string;
					center_lat: number;
					center_lng: number;
					qasa_area: string | null;
					landlords: string[];
					/** The town the area was picked from; null when typed by hand. */
					town_id: number | null;
					/** When the server last looked up the area's default places (spec 7.8). */
					places_fetched_at: string | null;
					created_at: string;
				};
				Insert: {
					name: string;
					center_lat: number;
					center_lng: number;
					qasa_area?: string | null;
					landlords?: string[];
					town_id?: number | null;
				};
				Update: {
					name?: string;
					center_lat?: number;
					center_lng?: number;
					qasa_area?: string | null;
					landlords?: string[];
					town_id?: number | null;
					/** Server only (secret key). */
					places_fetched_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'search_area_town_id_fkey';
						columns: ['town_id'];
						isOneToOne: false;
						referencedRelation: 'town';
						referencedColumns: ['id'];
					}
				];
			};
			place: {
				Row: {
					id: string;
					household_id: string;
					/** Set for a default place: the area it was found for. */
					search_area_id: string | null;
					name: string;
					category: PlaceCategory;
					lat: number;
					lng: number;
					address: string | null;
					is_default: boolean;
					/** A default place's OpenStreetMap object, or "center". */
					osm_id: string | null;
					hidden: boolean;
					/** Local time bus and train trips should arrive by (HH:MM:SS). */
					arrive_by: string;
					created_by: string | null;
					created_at: string;
				};
				Insert: {
					name: string;
					category: PlaceCategory;
					lat: number;
					lng: number;
					address?: string | null;
					arrive_by?: string;
					/** The rest are server only (secret key). */
					household_id?: string;
					search_area_id?: string | null;
					is_default?: boolean;
					osm_id?: string | null;
				};
				Update: {
					name?: string;
					category?: PlaceCategory;
					lat?: number;
					lng?: number;
					address?: string | null;
					hidden?: boolean;
					arrive_by?: string;
				};
				Relationships: [];
			};
			commute_time: {
				Row: {
					listing_id: string;
					place_id: string;
					mode: TravelMode;
					/** Null when there is no route. */
					minutes: number | null;
					distance_m: number | null;
					/** Transit only: changes, or null when it is quicker to walk all the way. */
					changes: number | null;
					/** Transit only: trips arriving in the two hours before the place's arrive_by. */
					departures: number | null;
					computed_at: string;
				};
				/** Server only (secret key). */
				Insert: {
					listing_id: string;
					place_id: string;
					mode: TravelMode;
					minutes: number | null;
					distance_m: number | null;
					changes?: number | null;
					departures?: number | null;
					computed_at?: string;
				};
				Update: never;
				Relationships: [];
			};
			/** Server only (secret key); members read it through listing_outside(). */
			outside_view: {
				Row: {
					cell_lat: number;
					cell_lng: number;
					outside: Outside | null;
					fetched_at: string | null;
					attempted_at: string;
				};
				Insert: {
					cell_lat: number;
					cell_lng: number;
					outside?: Outside | null;
					fetched_at?: string | null;
					attempted_at?: string;
				};
				Update: never;
				Relationships: [];
			};
			/** Server only (secret key); members read it through listing_surroundings(). */
			surroundings: {
				Row: {
					cell_lat: number;
					cell_lng: number;
					features: MapFeature[] | null;
					fetched_at: string | null;
					attempted_at: string;
				};
				Insert: {
					cell_lat: number;
					cell_lng: number;
					features?: MapFeature[] | null;
					fetched_at?: string | null;
					attempted_at?: string;
				};
				Update: never;
				Relationships: [];
			};
			scrape_run: {
				Row: {
					id: string;
					source: string;
					started_at: string;
					finished_at: string | null;
					found: number | null;
					new: number | null;
					errors: string | null;
					keys: string[] | null;
					failed_keys: string[] | null;
					skipped: ScrapeRunSkipped | null;
				};
				Insert: {
					source: string;
					started_at?: string;
					finished_at?: string | null;
					found?: number | null;
					new?: number | null;
					errors?: string | null;
					keys?: string[] | null;
					failed_keys?: string[] | null;
					skipped?: ScrapeRunSkipped | null;
				};
				Update: never;
				Relationships: [];
			};
			source_pause: {
				Row: {
					source: string;
					reason: string | null;
					paused_at: string;
					paused_by: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			listing_status: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					status: ListingStatusName;
					viewing_at: string | null;
					/** The last day to answer, for "offered" (spec 7.3): YYYY-MM-DD. */
					answer_by: string | null;
					changed_by: string | null;
					changed_at: string;
					/** Whose queue place an application used (spec 7.14); only on "applied". */
					queue_place_of: string | null;
					queue_place_both: boolean;
				};
				Insert: {
					listing_id: string;
					status: ListingStatusName;
					viewing_at?: string | null;
					answer_by?: string | null;
					queue_place_of?: string | null;
					queue_place_both?: boolean;
				};
				/** The one column that can be corrected. */
				Update: { queue_place_of?: string | null; queue_place_both?: boolean };
				Relationships: [
					{
						foreignKeyName: 'listing_status_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			listing_note: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					author_id: string | null;
					body: string;
					created_at: string;
					/** The app wrote it, so the other member is not told (spec 7.4). */
					written_by_app: boolean;
					/** From the viewing checklist or a spoken impression (spec 7.4, 7.15). */
					written_during: 'viewing' | 'impression' | null;
				};
				Insert: {
					listing_id: string;
					body: string;
					written_by_app?: boolean;
					written_during?: 'viewing' | 'impression';
				};
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'listing_note_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** What a source changed about a home; written by ingest_listings() (spec 7.2, 7.4). */
			listing_change: {
				Row: ListingChangeRow;
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'listing_change_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** Which changes a member has been told about (server only, spec 7.4). */
			listing_change_notice: {
				Row: { change_id: string; user_id: string; created_at: string; sent_at: string | null };
				Insert: { change_id: string; user_id: string };
				Update: { sent_at?: string | null };
				Relationships: [];
			};
			listing_hidden: {
				Row: {
					listing_id: string;
					household_id: string;
					hidden_by: string | null;
					hidden_at: string;
				};
				Insert: { listing_id: string };
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'listing_hidden_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: true;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			push_subscription: {
				Row: {
					id: string;
					user_id: string;
					endpoint: string;
					p256dh: string;
					auth: string;
					created_at: string;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			alert: {
				Row: {
					id: string;
					listing_id: string;
					user_id: string;
					score: number;
					channel: 'push';
					created_at: string;
					sent_at: string | null;
				};
				Insert: { listing_id: string; user_id: string; score: number; sent_at?: string | null };
				Update: { sent_at?: string | null };
				Relationships: [
					{
						foreignKeyName: 'alert_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			reminder: {
				Row: {
					id: string;
					listing_id: string;
					user_id: string;
					kind: ReminderKind;
					target_at: string;
					lead_hours: number;
					created_at: string;
					sent_at: string | null;
				};
				Insert: {
					listing_id: string;
					user_id: string;
					kind: ReminderKind;
					target_at: string;
					lead_hours: number;
					sent_at?: string | null;
				};
				Update: { sent_at?: string | null };
				Relationships: [
					{
						foreignKeyName: 'reminder_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			housing_queue: {
				Row: HousingQueueRow;
				Insert: HousingQueueFields & { user_id: string; joined_on: string };
				Update: HousingQueueFields & { user_id?: string; joined_on?: string };
				Relationships: [
					{
						foreignKeyName: 'housing_queue_landlord_id_fkey';
						columns: ['landlord_id'];
						isOneToOne: false;
						referencedRelation: 'landlord';
						referencedColumns: ['id'];
					}
				];
			};
			/** A household's plan for moving to a signed home (spec 7.19). */
			move_plan: {
				Row: MovePlanRow;
				Insert: { listing_id: string; move_in_on: string };
				Update: { move_in_on?: string; new_address?: string | null };
				Relationships: [
					{
						foreignKeyName: 'move_plan_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: true;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			move_task: {
				Row: MoveTaskRow;
				Insert: MoveTaskFields & {
					plan_id: string;
					kind?: MoveTaskKind;
					home_of?: string | null;
					notice_months?: number | null;
				};
				Update: MoveTaskFields & { done_at?: string | null };
				Relationships: [
					{
						foreignKeyName: 'move_task_plan_id_fkey';
						columns: ['plan_id'];
						isOneToOne: false;
						referencedRelation: 'move_plan';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'move_task_contact_id_fkey';
						columns: ['contact_id'];
						isOneToOne: false;
						referencedRelation: 'move_contact';
						referencedColumns: ['id'];
					}
				];
			};
			/** Written by set_move_contact() only. */
			move_contact: {
				Row: MoveContactRow;
				Insert: Record<never, never>;
				Update: Record<never, never>;
				Relationships: [];
			};
			move_reminder: {
				Row: {
					id: string;
					task_id: string;
					user_id: string;
					due_on: string;
					lead_days: number;
					created_at: string;
					sent_at: string | null;
				};
				Insert: {
					task_id: string;
					user_id: string;
					due_on: string;
					lead_days: number;
					sent_at?: string | null;
				};
				Update: { sent_at?: string | null };
				Relationships: [];
			};
			/** Each member's own rating after a viewing (spec 7.15); RLS shows only the member's own rows. */
			listing_rating: {
				Row: ListingRatingRow;
				Insert: ListingRatingFields & { listing_id: string; not_there?: boolean };
				Update: ListingRatingFields & { listing_id?: string; not_there?: boolean };
				Relationships: [
					{
						foreignKeyName: 'listing_rating_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** What each member thinks of a home (spec 7.3); written only by ask_opinion() and its kin. */
			listing_opinion: {
				Row: ListingOpinionRow;
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'listing_opinion_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** The household's shared checklist and questions for a viewing (spec 7.15). */
			signing_check: {
				Row: {
					listing_id: string;
					household_id: string;
					step: SigningStep;
					done: boolean;
					created_at: string;
					updated_by: string | null;
					updated_at: string;
				};
				Insert: { listing_id: string; step: SigningStep; done?: boolean };
				Update: { listing_id?: string; step?: SigningStep; done?: boolean };
				Relationships: [
					{
						foreignKeyName: 'signing_check_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			furniture: {
				Row: {
					id: string;
					household_id: string;
					name: string;
					width_cm: number;
					depth_cm: number;
					height_cm: number | null;
					in_parts: boolean;
					/** False for a piece that will not come along (spec 7.21). */
					coming: boolean;
					/** Null while not decided; 'buy' is not owned yet (spec 7.21). */
					choice: 'bring' | 'sell' | 'give' | 'throw' | 'buy' | null;
					created_at: string;
				};
				Insert: {
					name: string;
					width_cm: number;
					depth_cm: number;
					height_cm?: number | null;
					in_parts?: boolean;
					coming?: boolean;
					choice?: 'bring' | 'sell' | 'give' | 'throw' | 'buy' | null;
				};
				Update: {
					name?: string;
					width_cm?: number;
					depth_cm?: number;
					height_cm?: number | null;
					in_parts?: boolean;
					coming?: boolean;
					choice?: 'bring' | 'sell' | 'give' | 'throw' | 'buy' | null;
				};
				Relationships: [];
			};
			plan_scale: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					ax: number;
					ay: number;
					bx: number;
					by: number;
					length_cm: number;
					north: number | null;
					/** The drawing's width over its height; null until known. */
					ratio: number | null;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					plan_url: string;
					ax: number;
					ay: number;
					bx: number;
					by: number;
					length_cm: number;
					ratio?: number | null;
				};
				Update: {
					listing_id?: string;
					plan_url?: string;
					ax?: number;
					ay?: number;
					bx?: number;
					by?: number;
					length_cm?: number;
					north?: number | null;
					ratio?: number | null;
				};
				Relationships: [
					{
						foreignKeyName: 'plan_scale_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_reading: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					reading: Json | null;
					model: string | null;
					failed: boolean;
					attempts: number;
					updated_at: string;
				};
				Insert: never;
				Update: { reading?: Json; model?: string; failed?: boolean };
				Relationships: [
					{
						foreignKeyName: 'plan_reading_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_rooms: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					rooms: Json;
					updated_at: string;
				};
				Insert: { listing_id: string; plan_url: string; rooms: Json };
				Update: { listing_id?: string; plan_url?: string; rooms?: Json };
				Relationships: [
					{
						foreignKeyName: 'plan_rooms_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_correction: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					windows: Json | null;
					doors: Json | null;
					mirrored: boolean;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					plan_url: string;
					windows?: Json | null;
					doors?: Json | null;
					mirrored?: boolean;
				};
				Update: { windows?: Json | null; doors?: Json | null; mirrored?: boolean };
				Relationships: [
					{
						foreignKeyName: 'plan_correction_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_door: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					x: number;
					y: number;
					width_cm: number | null;
					is_front: boolean;
					updated_by: string | null;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					plan_url: string;
					x: number;
					y: number;
					width_cm?: number | null;
					is_front?: boolean;
				};
				Update: { width_cm?: number | null; is_front?: boolean };
				Relationships: [
					{
						foreignKeyName: 'plan_door_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_measure: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					room: string;
					x: number | null;
					y: number | null;
					width_cm: number | null;
					length_cm: number | null;
					height_cm: number | null;
					width_ok: boolean;
					length_ok: boolean;
					updated_by: string | null;
					created_at: string;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					plan_url?: string;
					room?: string;
					x?: number | null;
					y?: number | null;
					width_cm?: number | null;
					length_cm?: number | null;
					height_cm?: number | null;
					width_ok?: boolean;
					length_ok?: boolean;
				};
				Update: {
					width_cm?: number | null;
					length_cm?: number | null;
					height_cm?: number | null;
					width_ok?: boolean;
					length_ok?: boolean;
				};
				Relationships: [
					{
						foreignKeyName: 'plan_measure_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_cleared: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					pieces: Json;
					updated_at: string;
				};
				Insert: { listing_id: string; plan_url: string; pieces: Json };
				Update: { listing_id?: string; plan_url?: string; pieces?: Json };
				Relationships: [
					{
						foreignKeyName: 'plan_cleared_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_materials_reading: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					photos_hash: string;
					materials: Json | null;
					model: string | null;
					failed: boolean;
					attempts: number;
					updated_at: string;
				};
				Insert: never;
				Update: { materials?: Json; model?: string; failed?: boolean };
				Relationships: [
					{
						foreignKeyName: 'plan_materials_reading_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_photo_reading: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					photos_hash: string;
					compared: Json | null;
					model: string | null;
					failed: boolean;
					attempts: number;
					updated_at: string;
				};
				Insert: never;
				Update: { compared?: Json; model?: string; failed?: boolean };
				Relationships: [
					{
						foreignKeyName: 'plan_photo_reading_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_photo_no: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					kind: string;
					x: number;
					y: number;
					updated_at: string;
				};
				Insert: { listing_id: string; plan_url: string; kind: string; x: number; y: number };
				Update: { listing_id?: string; plan_url?: string; kind?: string; x?: number; y?: number };
				Relationships: [
					{
						foreignKeyName: 'plan_photo_no_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			plan_materials: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					materials: Json;
					updated_at: string;
				};
				Insert: { listing_id: string; plan_url: string; materials: Json };
				Update: { listing_id?: string; plan_url?: string; materials?: Json };
				Relationships: [
					{
						foreignKeyName: 'plan_materials_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			furniture_place: {
				Row: {
					household_id: string;
					listing_id: string;
					plan_url: string;
					furniture_id: string;
					x: number;
					y: number;
					turn: number;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					plan_url: string;
					furniture_id: string;
					x: number;
					y: number;
					turn: number;
				};
				Update: {
					listing_id?: string;
					plan_url?: string;
					furniture_id?: string;
					x?: number;
					y?: number;
					turn?: number;
				};
				Relationships: [
					{
						foreignKeyName: 'furniture_place_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'furniture_place_furniture_id_fkey';
						columns: ['furniture_id'];
						isOneToOne: false;
						referencedRelation: 'furniture';
						referencedColumns: ['id'];
					}
				];
			};
			viewing_check: {
				Row: {
					listing_id: string;
					household_id: string;
					kind: 'check' | 'question';
					/** A key from CHECK_ITEMS, or the item's own text. */
					item: string;
					done: boolean;
					mark: 'good' | 'fair' | 'poor' | null;
					answer: string | null;
					created_at: string;
					updated_by: string | null;
					updated_at: string;
				};
				Insert: {
					listing_id: string;
					kind?: 'check' | 'question';
					item: string;
					done?: boolean;
					mark?: 'good' | 'fair' | 'poor' | null;
					answer?: string | null;
				};
				Update: { done?: boolean; mark?: 'good' | 'fair' | 'poor' | null; answer?: string | null };
				Relationships: [
					{
						foreignKeyName: 'viewing_check_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			scam_flag: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					/** A dismissed sign's key (warning-signs.ts); null for a flag by hand. */
					sign: string | null;
					/** Why a member flagged the home; null for a dismissal. */
					reason: string | null;
					created_by: string | null;
					created_at: string;
				};
				Insert: {
					listing_id: string;
					sign?: string | null;
					reason?: string | null;
				};
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'scam_flag_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			move_in_inspection: {
				Row: {
					listing_id: string;
					household_id: string;
					inspected_on: string;
					/** Meter readings as they were read. */
					electricity: string | null;
					water: string | null;
					heating: string | null;
					keys: number | null;
					tags: number | null;
					created_by: string | null;
					created_at: string;
					updated_by: string | null;
					updated_at: string;
				};
				Insert: { listing_id: string; inspected_on: string };
				Update: {
					inspected_on?: string;
					electricity?: string | null;
					water?: string | null;
					heating?: string | null;
					keys?: number | null;
					tags?: number | null;
				};
				Relationships: [];
			};
			inspection_room: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					kind: InspectionRoomKind;
					/** "Bedroom 2", where there are several. */
					number: number | null;
					/** The member's own name for it. */
					name: string | null;
					position: number;
					condition: 'good' | 'faults' | null;
					note: string | null;
					created_at: string;
					updated_by: string | null;
					updated_at: string;
				};
				Insert: {
					id: string;
					listing_id: string;
					kind: InspectionRoomKind;
					number?: number | null;
					name?: string | null;
					position?: number;
					condition?: 'good' | 'faults' | null;
					note?: string | null;
				};
				Update: {
					name?: string | null;
					condition?: 'good' | 'faults' | null;
					note?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'inspection_room_listing_id_household_id_fkey';
						columns: ['listing_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_in_inspection';
						referencedColumns: ['listing_id', 'household_id'];
					}
				];
			};
			inspection_fault: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					room_id: string | null;
					body: string;
					found_on: string;
					created_by: string | null;
					created_at: string;
				};
				Insert: {
					id: string;
					listing_id: string;
					room_id?: string | null;
					body: string;
					found_on: string;
				};
				Update: { room_id?: string | null; body?: string; found_on?: string };
				Relationships: [];
			};
			inspection_photo: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					room_id: string | null;
					fault_id: string | null;
					/** In the viewing-photos bucket; set by the database. */
					path: string;
					small_path: string;
					taken_at: string;
					uploaded_by: string | null;
					created_at: string;
					/** Null until the file is there. */
					uploaded_at: string | null;
				};
				Insert: {
					id: string;
					listing_id: string;
					room_id?: string | null;
					fault_id?: string | null;
					taken_at?: string;
				};
				Update: { uploaded_at?: string };
				Relationships: [];
			};
			/** The numbered boxes of a moving plan (spec 7.19). */
			move_item: {
				Row: {
					id: string;
					plan_id: string;
					household_id: string;
					list: 'buy' | 'part' | 'tell';
					name: string;
					quantity: number | null;
					/** Kronor: at most this to buy, or what is asked for it. */
					price: number | null;
					sold_for: number | null;
					link: string | null;
					room: string | null;
					needed: 'before' | 'first_night' | 'later' | null;
					how: 'sell' | 'give' | 'throw' | null;
					assignee_id: string | null;
					note: string | null;
					created_at: string;
					done_at: string | null;
					/** Set by the database, as is the piece of furniture it is about (spec 7.21). */
					done_by: string | null;
					furniture_id: string | null;
					/** Friends are asked on the link whether they can bring it, and who does. */
					from_friends: boolean;
					brought_by: string | null;
				};
				Insert: {
					id: string;
					plan_id: string;
					list: 'buy' | 'part' | 'tell';
					name: string;
				} & MoveItemFields;
				Update: {
					name?: string;
					done_at?: string | null;
					brought_by?: string | null;
				} & MoveItemFields;
				Relationships: [
					{
						foreignKeyName: 'move_item_furniture_id_fkey';
						columns: ['furniture_id'];
						isOneToOne: true;
						referencedRelation: 'furniture';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'move_item_brought_by_fkey';
						columns: ['brought_by', 'plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_helper';
						referencedColumns: ['id', 'plan_id', 'household_id'];
					}
				];
			};
			move_part: {
				Row: MovePartFields &
					MovePartPlace & {
						id: string;
						household_id: string;
						plan_id: string;
						created_at: string;
					};
				Insert: MovePartFields & Partial<MovePartPlace> & { plan_id: string };
				Update: Partial<MovePartFields & MovePartPlace>;
				Relationships: [
					{
						foreignKeyName: 'move_part_plan_id_fkey';
						columns: ['plan_id'];
						isOneToOne: false;
						referencedRelation: 'move_plan';
						referencedColumns: ['id'];
					}
				];
			};
			/** Which members know that friends can see the addresses. Server only. */
			move_address_notice: {
				Row: { plan_id: string; user_id: string; shown_on: string };
				Insert: { plan_id: string; user_id: string; shown_on: string };
				Update: { shown_on: string };
				Relationships: [];
			};
			move_eve_notice: {
				Row: { plan_id: string; user_id: string; day: string };
				Insert: { plan_id: string; user_id: string; day: string };
				Update: { day: string };
				Relationships: [];
			};
			/** The first day of the move that a member was told the weather for. Server only. */
			move_weather_notice: {
				Row: { plan_id: string; user_id: string; day: string };
				Insert: { plan_id: string; user_id: string; day: string };
				Update: { day: string };
				Relationships: [];
			};
			/** SMHI's forecast per town; server only. Members read it through move_forecasts(). */
			town_forecast: {
				Row: {
					town_id: number;
					made_at: string | null;
					hours: ForecastHour[] | null;
					fetched_at: string | null;
					attempted_at: string;
				};
				Insert: { town_id: number; attempted_at?: string };
				Update: { made_at: string; hours: ForecastHour[]; fetched_at: string };
				Relationships: [];
			};
			/** Until when a member has been told who is late. Server only. */
			move_late_notice: {
				Row: { plan_id: string; user_id: string; told_until: string };
				Insert: { plan_id: string; user_id: string; told_until: string };
				Update: { told_until: string };
				Relationships: [];
			};
			/** Opened, closed and set by functions. */
			move_invite: {
				Row: InviteSettings & {
					plan_id: string;
					household_id: string;
					open: boolean;
					opened_at: string | null;
					/** What friends are asked to bring, and about food; null asks nothing. */
					asks: MoveThing[];
					food_question: string | null;
					/** A Google Maps link to where the van is. */
					van_url: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			/** What is heavy to carry: a piece of furniture or the household's own words. */
			move_heavy: {
				Row: {
					id: string;
					household_id: string;
					plan_id: string;
					furniture_id: string | null;
					name: string | null;
					created_at: string;
				};
				Insert: { plan_id: string } & ({ furniture_id: string } | { name: string });
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'move_heavy_furniture_id_household_id_fkey';
						columns: ['furniture_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'furniture';
						referencedColumns: ['id', 'household_id'];
					}
				];
			};
			/** What has to be done in a part of the move, which friends can take. */
			move_job: {
				Row: {
					id: string;
					household_id: string;
					plan_id: string;
					part_id: string;
					name: string;
					note: string | null;
					needed: number;
					created_at: string;
				};
				Insert: {
					plan_id: string;
					part_id: string;
					name: string;
					note?: string | null;
					needed?: number;
				};
				Update: { name?: string; note?: string | null; needed?: number };
				Relationships: [];
			};
			/** Which friend does what: only one who comes to the job's part. */
			move_helper_job: {
				Row: {
					job_id: string;
					helper_id: string;
					part_id: string;
					plan_id: string;
					household_id: string;
					created_at: string;
				};
				Insert: { job_id: string; helper_id: string; part_id: string; plan_id: string };
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'move_helper_job_job_id_part_id_plan_id_household_id_fkey';
						columns: ['job_id', 'part_id', 'plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_job';
						referencedColumns: ['id', 'part_id', 'plan_id', 'household_id'];
					}
				];
			};
			/** Friends and their answers; saved by functions, and deleted 14 days after the move. */
			move_helper: {
				Row: {
					id: string;
					household_id: string;
					plan_id: string;
					name: string;
					/** The friend's own words. */
					message: string | null;
					/** The members' words, which the friend never sees. */
					note: string | null;
					declined: boolean;
					/** They have answered on the link themselves. */
					from_link: boolean;
					answered_at: string | null;
					/** A member has changed the friend's answer. */
					corrected: boolean;
					told_apart: boolean;
					/** They have agreed to be named to others with the link. */
					named: boolean;
					/** What the page promised when they answered. */
					keep_days: number;
					/** What they bring besides what is on the list "To buy", and want to eat. */
					brings: MoveThing[];
					brings_own: string | null;
					food: string | null;
					created_by: string | null;
					created_at: string;
				};
				Insert: never;
				Update: {
					told_apart?: boolean;
					brings?: MoveThing[];
					brings_own?: string | null;
					food?: string | null;
				};
				Relationships: [];
			};
			move_helper_part: {
				Row: {
					helper_id: string;
					part_id: string;
					plan_id: string;
					household_id: string;
					/** When the part was as they said yes. */
					day: string;
					starts_at: string | null;
					/** False when the page showed no time then. */
					time_known: boolean;
					/** When they can; null is from its start, or to its end. */
					stays_from: string | null;
					stays_until: string | null;
					/** When a member ticked that they have come. */
					here_at: string | null;
					/** When they have said they will be there, if they are late. */
					late_to: string | null;
					late_said_at: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'move_helper_part_helper_id_plan_id_household_id_fkey';
						columns: ['helper_id', 'plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_helper';
						referencedColumns: ['id', 'plan_id', 'household_id'];
					}
				];
			};
			/** Server only (secret key): until when a member has been told of the answers. */
			move_helper_notice: {
				Row: { plan_id: string; user_id: string; told_until: string };
				Insert: { plan_id: string; user_id: string; told_until: string };
				Update: { told_until: string };
				Relationships: [];
			};
			moving_box: {
				Row: {
					id: string;
					plan_id: string;
					household_id: string;
					/** Written on the box, so it never changes. */
					number: number;
					room: string | null;
					contents: string | null;
					fragile: boolean;
					heavy: boolean;
					open_first: boolean;
					created_by: string | null;
					created_at: string;
					updated_by: string | null;
					updated_at: string;
					/** Ticked out of the old home and into the new one; who is set by the database. */
					out_at: string | null;
					out_by: string | null;
					in_at: string | null;
					in_by: string | null;
					/** What became of it in the new home; null while it is closed. */
					done_as: 'unpacked' | 'stored' | 'given' | null;
					done_at: string | null;
					done_by: string | null;
					damage: string | null;
				};
				Insert: {
					id: string;
					plan_id: string;
					number: number;
					room?: string | null;
					contents?: string | null;
					fragile?: boolean;
					heavy?: boolean;
					open_first?: boolean;
				};
				Update: {
					room?: string | null;
					contents?: string | null;
					fragile?: boolean;
					heavy?: boolean;
					open_first?: boolean;
					out_at?: string | null;
					in_at?: string | null;
					done_as?: 'unpacked' | 'stored' | 'given' | null;
					done_at?: string | null;
					damage?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'moving_box_plan_id_household_id_fkey';
						columns: ['plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_plan';
						referencedColumns: ['id', 'household_id'];
					}
				];
			};
			moving_piece: {
				Row: {
					plan_id: string;
					furniture_id: string;
					household_id: string;
					out_at: string | null;
					out_by: string | null;
					in_at: string | null;
					in_by: string | null;
				};
				Insert: { plan_id: string; furniture_id: string };
				Update: { out_at?: string | null; in_at?: string | null };
				Relationships: [
					{
						foreignKeyName: 'moving_piece_plan_id_household_id_fkey';
						columns: ['plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_plan';
						referencedColumns: ['id', 'household_id'];
					}
				];
			};
			moving_room: {
				Row: {
					id: string;
					plan_id: string;
					household_id: string;
					name: string;
					/** May be on a printed label, so it never changes. */
					letter: string;
					tape: Tape | null;
					created_at: string;
				};
				/** Added by the database, with the first box that goes there. */
				Insert: never;
				Update: { tape?: Tape | null };
				Relationships: [
					{
						foreignKeyName: 'moving_room_plan_id_household_id_fkey';
						columns: ['plan_id', 'household_id'];
						isOneToOne: false;
						referencedRelation: 'move_plan';
						referencedColumns: ['id', 'household_id'];
					}
				];
			};
			moving_box_photo: {
				Row: {
					id: string;
					box_id: string;
					plan_id: string;
					household_id: string;
					/** In the viewing-photos bucket; set by the database. */
					path: string;
					small_path: string;
					taken_at: string;
					uploaded_by: string | null;
					created_at: string;
					/** Null until the file is there. */
					uploaded_at: string | null;
				};
				Insert: { id: string; box_id: string; taken_at?: string };
				Update: { uploaded_at?: string };
				Relationships: [];
			};
			/** Photos of a move: friends' through the link, and the members' own. */
			move_photo: {
				Row: {
					id: string;
					plan_id: string;
					household_id: string;
					/** In the viewing-photos bucket; set by the database. */
					path: string;
					small_path: string;
					/** A friend's: the link it came through, while that is there. */
					link_id: string | null;
					/** The browser that sent it; only the server can read it. */
					guest_id: string | null;
					from_friend: boolean;
					uploaded_by: string | null;
					/** Null when the camera did not say. */
					taken_at: string | null;
					/** A friend's photo that is not saved is deleted 30 days after the move. */
					saved_at: string | null;
					created_at: string;
					/** Null until the file is there. */
					uploaded_at: string | null;
				};
				Insert: { id: string; plan_id: string; taken_at?: string };
				Update: { uploaded_at?: string; saved_at?: string; taken_at?: string | null };
				Relationships: [];
			};
			/** The link that shows a move's photos to those who helped; one per move. */
			move_recap: {
				Row: {
					plan_id: string;
					household_id: string;
					token: string;
					language: Language;
					greeting: string | null;
					photo_ids: string[];
					cover_id: string | null;
					show_numbers: boolean;
					created_by: string | null;
					created_at: string;
					expires_at: string;
					views: number;
					viewed_at: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			move_cost: {
				Row: {
					id: string;
					plan_id: string;
					household_id: string;
					kind: MoveCostKind;
					home_of: string | null;
					/** Only for the members' own lines. */
					name: string | null;
					/** Null: what the app works out, or not known. */
					amount: number | null;
					old_rent: number | null;
					/** Paid, or received for the old deposit; null until then. */
					paid_amount: number | null;
					payer: 'member' | 'both' | 'friend' | null;
					payer_id: string | null;
					payer_helper: string | null;
					payer_name: string | null;
					repaid_at: string | null;
					repaid_by: string | null;
					settled_at: string | null;
					created_at: string;
					updated_at: string;
				};
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'move_cost_payer_helper_fkey';
						columns: ['payer_helper'];
						isOneToOne: false;
						referencedRelation: 'move_helper';
						referencedColumns: ['id'];
					}
				];
			};
			move_cost_notice: {
				Row: { plan_id: string; user_id: string; day: string };
				Insert: { plan_id: string; user_id: string; day: string };
				Update: { day: string };
				Relationships: [];
			};
			move_photo_notice: {
				Row: { plan_id: string; user_id: string; day: string };
				Insert: { plan_id: string; user_id: string; day: string };
				Update: { day: string };
				Relationships: [];
			};
			viewing_photo: {
				Row: {
					id: string;
					listing_id: string;
					household_id: string;
					/** In the viewing-photos bucket; set by the database. */
					path: string;
					small_path: string;
					/** The check it was taken for; null for one of the home. */
					item: string | null;
					uploaded_by: string | null;
					created_at: string;
					/** Null until the file is there. */
					uploaded_at: string | null;
				};
				Insert: { id: string; listing_id: string; item?: string | null };
				Update: { uploaded_at?: string };
				Relationships: [
					{
						foreignKeyName: 'viewing_photo_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					}
				];
			};
			/** Files of removed photos still to remove from Storage; server only. */
			viewing_photo_removal: {
				Row: { path: string; removed_at: string };
				Insert: { path: string };
				Update: { path?: string };
				Relationships: [];
			};
			queue_reminder: {
				Row: {
					id: string;
					queue_id: string;
					user_id: string;
					due_on: string;
					lead_days: number;
					created_at: string;
					sent_at: string | null;
				};
				Insert: {
					queue_id: string;
					user_id: string;
					due_on: string;
					lead_days: number;
					sent_at?: string | null;
				};
				Update: { sent_at?: string | null };
				Relationships: [];
			};
			digest: {
				Row: {
					id: string;
					user_id: string;
					slot_at: string;
					created_at: string;
					sent_at: string | null;
					listings: number;
				};
				Insert: {
					user_id: string;
					slot_at: string;
					listings?: number;
					sent_at?: string | null;
				};
				Update: { sent_at?: string | null };
				Relationships: [];
			};
			vacancy_page_change: {
				Row: {
					id: string;
					landlord_id: string;
					detected_at: string;
					/** The page's text outside its homes before and after the change (issue #160). */
					before_text: string | null;
					after_text: string | null;
					/** The AI sentence about what changed; null until described, or when it could not be. */
					summary_sv: string | null;
					summary_en: string | null;
					summary_model: string | null;
					/** When a description was tried. */
					described_at: string | null;
				};
				Insert: never;
				Update: {
					summary_sv?: string | null;
					summary_en?: string | null;
					summary_model?: string | null;
					described_at?: string | null;
				};
				Relationships: [];
			};
			vacancy_page_notice: {
				Row: {
					id: string;
					change_id: string;
					user_id: string;
					created_at: string;
					sent_at: string | null;
				};
				Insert: {
					change_id: string;
					user_id: string;
					sent_at?: string | null;
				};
				Update: { sent_at?: string | null };
				Relationships: [];
			};
			notification: {
				Row: NotificationRow;
				Insert: {
					user_id: string;
					kind: NotificationKind;
					listing_id?: string | null;
					title: string;
					body: string;
					url: string;
					created_at?: string;
					read_at?: string | null;
					opened_at?: string | null;
					change_id?: string | null;
					note_id?: string | null;
				};
				Update: { read_at?: string | null; opened_at?: string | null };
				Relationships: [
					{
						foreignKeyName: 'notification_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'notification_change_id_fkey';
						columns: ['change_id'];
						isOneToOne: false;
						referencedRelation: 'listing_change';
						referencedColumns: ['id'];
					}
				];
			};
			/** Status changes a member has not been told about yet (spec 7.4). */
			status_notice: {
				Row: { status_id: string; user_id: string; created_at: string };
				Insert: { status_id: string; user_id: string; created_at?: string };
				Update: never;
				Relationships: [];
			};
			note_notice: {
				Row: { note_id: string; user_id: string; created_at: string };
				Insert: { note_id: string; user_id: string; created_at?: string };
				Update: never;
				Relationships: [];
			};
			/** Questions and answers about homes a member has not been told of yet; only the server reads it. */
			opinion_notice: {
				Row: OpinionNoticeRow;
				Insert: OpinionNoticeRow;
				Update: never;
				Relationships: [];
			};
			move_task_notice: {
				Row: MoveTaskNoticeRow;
				Insert: MoveTaskNoticeRow;
				Update: never;
				Relationships: [];
			};
			rating_notice: {
				Row: RatingNoticeRow;
				Insert: RatingNoticeRow;
				Update: never;
				Relationships: [];
			};
			finance_profile: {
				Row: FinanceProfileRow;
				Insert: { user_id: string } & FinanceFields;
				Update: FinanceFields;
				Relationships: [];
			};
			/** Members never read `key_hash`; a key is made with `create_autofill_key()`. */
			autofill_key: {
				Row: { user_id: string; created_at: string; last_used_at: string | null };
				Insert: never;
				Update: never;
				Relationships: [];
			};
			member_photo: {
				/** `photo` is a small JPEG as base64; `of_both`: it shows both members, and
				    `in_use` says whether landlords see it in place of each member's own. */
				Row: {
					user_id: string;
					household_id: string;
					photo: string;
					of_both: boolean;
					in_use: boolean;
				};
				Insert: { user_id: string; photo: string; of_both?: boolean };
				Update: { photo?: string; in_use?: boolean };
				Relationships: [];
			};
			application_check: {
				Row: ApplicationCheckRow;
				Insert: {
					user_id: string;
					item: ApplicationItem;
					ready?: boolean;
					ready_on?: string | null;
					note?: string | null;
				};
				Update: { ready?: boolean; ready_on?: string | null; note?: string | null };
				Relationships: [];
			};
			message_template: {
				Row: {
					id: string;
					household_id: string;
					name: string;
					body_sv: string | null;
					body_en: string | null;
					created_by: string | null;
					created_at: string;
					updated_at: string;
				};
				Insert: { name: string; body_sv?: string | null; body_en?: string | null };
				Update: { name?: string; body_sv?: string | null; body_en?: string | null };
				Relationships: [];
			};
			share_link: {
				Row: {
					id: string;
					household_id: string;
					token: string;
					label: string | null;
					fields: SummaryField[];
					rent_sek: number | null;
					language: Language;
					created_by: string | null;
					created_at: string;
					expires_at: string;
					revoked_at: string | null;
				};
				Insert: {
					label?: string | null;
					fields: SummaryField[];
					rent_sek?: number | null;
					language?: Language;
					expires_at: string;
				};
				Update: { revoked_at: string };
				Relationships: [];
			};
			share_link_view: {
				Row: {
					id: number;
					share_link_id: string;
					household_id: string;
					kind: 'page' | 'pdf';
					viewed_at: string;
				};
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'share_link_view_share_link_id_fkey';
						columns: ['share_link_id'];
						isOneToOne: false;
						referencedRelation: 'share_link';
						referencedColumns: ['id'];
					}
				];
			};
			model_link: {
				Row: {
					id: string;
					household_id: string;
					listing_id: string;
					plan_url: string;
					ratio: number;
					token: string;
					name: string;
					greeting: string | null;
					language: Language;
					show_ad: boolean;
					created_by: string | null;
					created_at: string;
					expires_at: string;
					revoked_at: string | null;
				};
				Insert: never;
				Update: { revoked_at: string };
				Relationships: [];
			};
			helper_link: {
				Row: {
					id: string;
					household_id: string;
					plan_id: string;
					token: string;
					label: string | null;
					language: Language;
					created_by: string | null;
					created_at: string;
					expires_at: string;
					revoked_at: string | null;
				};
				Insert: never;
				Update: { revoked_at: string };
				Relationships: [];
			};
			helper_link_view: {
				Row: { id: number; helper_link_id: string; household_id: string; viewed_at: string };
				Insert: never;
				Update: never;
				Relationships: [];
			};
			model_link_view: {
				Row: { id: number; model_link_id: string; household_id: string; viewed_at: string };
				Insert: never;
				Update: never;
				Relationships: [];
			};
			shortlist: {
				Row: {
					id: string;
					household_id: string;
					token: string;
					name: string;
					greeting: string | null;
					language: Language;
					created_by: string | null;
					created_at: string;
					expires_at: string;
					revoked_at: string | null;
					/** The page of one home, made by share_home(). */
					whole_home: boolean;
					/** What of the ad that page shows, and which of the household's own photos and notes. */
					parts: HomePart[];
					photo_ids: string[];
					note_ids: string[];
				};
				Insert: never;
				Update: {
					revoked_at?: string;
					greeting?: string | null;
					parts?: HomePart[];
					photo_ids?: string[];
					note_ids?: string[];
				};
				Relationships: [];
			};
			shortlist_listing: {
				Row: {
					shortlist_id: string;
					listing_id: string;
					household_id: string;
					position: number;
				};
				Insert: never;
				Update: never;
				Relationships: [
					{
						foreignKeyName: 'shortlist_listing_listing_id_fkey';
						columns: ['listing_id'];
						isOneToOne: false;
						referencedRelation: 'listing';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'shortlist_listing_shortlist_id_fkey';
						columns: ['shortlist_id'];
						isOneToOne: false;
						referencedRelation: 'shortlist';
						referencedColumns: ['id'];
					}
				];
			};
			shortlist_view: {
				Row: { id: number; shortlist_id: string; household_id: string; viewed_at: string };
				Insert: never;
				Update: never;
				Relationships: [];
			};
			app_admin: {
				Row: { user_id: string; created_at: string };
				Insert: never;
				Update: never;
				Relationships: [];
			};
			/** One stage of an hourly run (issue #118); admins read, the server writes. */
			job_run: {
				Row: JobRunRow & { id: string };
				Insert: JobRunRow;
				Update: never;
				Relationships: [];
			};
			alert_run: {
				Row: {
					id: string;
					started_at: string;
					finished_at: string | null;
					members: number | null;
					sent: number | null;
					recorded: number | null;
					held: number | null;
					failed: number | null;
					removed_subscriptions: number | null;
					errors: string | null;
				};
				Insert: {
					started_at?: string;
					finished_at?: string | null;
					members?: number | null;
					sent?: number | null;
					recorded?: number | null;
					held?: number | null;
					failed?: number | null;
					removed_subscriptions?: number | null;
					errors?: string | null;
				};
				Update: never;
				Relationships: [];
			};
			town: {
				Row: {
					/** The GeoNames id. */
					id: number;
					name: string;
					municipality: string;
					county: string;
					lat: number;
					lng: number;
					population: number;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			landlord: {
				Row: {
					id: string;
					name: string;
					municipality: string;
					website: string | null;
					/** The vacancy page read as text when there is no adapter (spec 5). */
					vacancy_url: string | null;
					/** Every municipality the landlord lets homes in (seeded from Boio). */
					municipalities: string[];
					/** The landlord's page on Boio, when its homes come through Boio. */
					boio_slug: string | null;
					/** Whether it has a queue of its own (spec 7.14); null when nobody has checked. */
					has_queue: boolean | null;
					/** The page where a member joins the queue. */
					queue_url: string | null;
					queue_renew_months: number | null;
					queue_costs: boolean;
					created_at: string;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
			landlord_suggestion: {
				Row: {
					id: string;
					household_id: string;
					suggested_by: string | null;
					name: string;
					municipality: string;
					website: string | null;
					status: LandlordSuggestionStatus;
					landlord_id: string | null;
					created_at: string;
					decided_at: string | null;
				};
				Insert: never;
				Update: never;
				Relationships: [];
			};
		};
		Views: { [_ in never]: never };
		Functions: {
			create_household: {
				Args: { p_name: string };
				Returns: string;
			};
			invite_household_member: {
				Args: { p_email: string };
				Returns: 'invited' | 'joined' | 'asked';
			};
			/** Members of the household who have never signed in (spec 7.1). */
			household_waiting_members: {
				Args: never;
				Returns: { user_id: string; sent_at: string }[];
			};
			/** The open invitation to the signed-in user's address: none or one row. */
			my_household_invitation: {
				Args: never;
				Returns: HouseholdInvitationToMe[];
			};
			accept_household_invitation: {
				Args: { p_id: string; p_delete_household?: boolean };
				Returns: undefined;
			};
			decline_household_invitation: {
				Args: { p_id: string };
				Returns: undefined;
			};
			remove_household_member: {
				Args: { p_user_id: string };
				Returns: undefined;
			};
			/** The last application day a member confirmed from the landlord's reply (spec 7.3). */
			set_listing_last_day: {
				Args: { p_listing: string; p_day: string };
				Returns: undefined;
			};
			/** The household keeps waiting for the landlord's answer (spec 7.7); an undo sends the time before, or null. */
			keep_waiting: {
				Args: { p_listing: string; p_at?: string | null };
				Returns: undefined;
			};
			/** Sets or clears the way a home's balcony or windows face (spec 7.18). */
			set_listing_facing: {
				Args: { p_listing: string; p_facing: Facing | null };
				Returns: undefined;
			};
			/** Sets or clears how many stairs up a home is (spec 7.21). */
			set_listing_floor: {
				Args: { p_listing: string; p_floor: number | null };
				Returns: undefined;
			};
			/** Removes a home's looked-up position, or takes it back (spec 7.8). */
			set_listing_position_rejected: {
				Args: { p_listing: string; p_rejected: boolean };
				Returns: undefined;
			};
			/** Takes back the caller's own latest status change, within ten minutes (spec 7.3). */
			undo_listing_status: {
				Args: { p_id: string };
				Returns: undefined;
			};
			export_my_data: {
				Args: never;
				Returns: Json;
			};
			leave_household: {
				Args: { p_delete_household?: boolean };
				Returns: 'left' | 'deleted';
			};
			ingest_listings: {
				Args: { p_source: FetchedSourceName; p_listings: Json; p_household?: string };
				Returns: { found: number; new: number };
			};
			/** Claims a fetch for a household whose areas changed; with no household, marks all as fetched (spec 7.10). */
			claim_area_refresh: {
				Args: { p_household?: string };
				Returns: boolean;
			};
			/** Marks the listings an area refresh brought in as never alerted (spec 7.10). */
			skip_area_refresh_alerts: {
				Args: { p_household: string };
				Returns: number;
			};
			save_push_subscription: {
				Args: { p_endpoint: string; p_p256dh: string; p_auth: string };
				Returns: undefined;
			};
			pending_alerts: {
				Args: never;
				Returns: PendingAlertRecipient[];
			};
			/** Daily digests due now (spec 7.4). */
			pending_digests: {
				Args: never;
				Returns: PendingDigestRecipient[];
			};
			pending_reminders: {
				Args: never;
				Returns: PendingReminderRecipient[];
			};
			/** Changes to homes the household follows, not told yet (spec 7.4). */
			pending_listing_changes: {
				Args: never;
				Returns: PendingChangeRecipient[];
			};
			/** A moving plan with its first tasks (spec 7.19); returns the plan's id. */
			start_move_in_inspection: {
				Args: {
					p_listing: string;
					p_on: string;
					p_rooms: {
						id: string;
						kind: InspectionRoomKind;
						number: number | null;
						position: number;
					}[];
				};
				Returns: undefined;
			};
			create_move_plan: {
				Args: { p_listing: string; p_move_in_on: string; p_tasks: NewMoveTask[] };
				Returns: string;
			};
			/** Adds the plan's task for the last boxes, once, when a box has come. */
			add_boxes_task: { Args: { p_plan: string }; Returns: undefined };
			/** Changes the move-in date and the dates of open tasks nobody changed by hand. */
			reschedule_move_plan: {
				Args: {
					p_plan: string;
					p_move_in_on: string;
					p_dates: { id: string; due_on: string | null }[];
				};
				Returns: undefined;
			};
			/** Reminders for moving plans that are due now (spec 7.19). */
			/** Who a task is about: one of the plan's, a new one (no id) or none. */
			set_move_contact: {
				Args: {
					p_task: string;
					p_contact: string | null;
					p_name?: string | null;
					p_phone?: string | null;
					p_email?: string | null;
					p_role?: string | null;
				};
				Returns: undefined;
			};
			/** What came of a call; null ends the wait. */
			log_move_call: {
				Args: {
					p_task: string;
					p_result: 'done' | 'waiting' | 'no_answer' | null;
					p_follow_up_on?: string | null;
					/** Only another day: who called, and when, stay. */
					p_same_call?: boolean;
					p_note?: string | null;
				};
				Returns: undefined;
			};
			/** The undo of a call: the task as it was before it. */
			restore_move_call: {
				Args: {
					p_task: string;
					p_result: 'waiting' | 'no_answer' | null;
					p_follow_up_on: string | null;
					p_called_at: string | null;
					p_called_by: string | null;
				};
				Returns: undefined;
			};
			add_move_task_note: { Args: { p_task: string; p_text: string }; Returns: undefined };
			prune_move_contacts: { Args: Record<never, never>; Returns: number };
			pending_move_reminders: {
				Args: Record<never, never>;
				Returns: PendingMoveReminderRecipient[];
			};
			/** Status changes the other member made, ready to be told (spec 7.4). */
			pending_status_notices: {
				Args: { p_listing?: string | null };
				Returns: PendingStatusRecipient[];
			};
			/** Notes the other member wrote, ready to be told (spec 7.4). */
			pending_note_notices: {
				Args: { p_listing?: string | null; p_done?: boolean };
				Returns: PendingNoteRecipient[];
			};
			/** Questions and answers about homes that are ready to be told (spec 7.4); only the server calls it. */
			pending_opinion_notices: {
				Args: { p_listing?: string | null };
				Returns: PendingOpinionRecipient[];
			};
			/** Server only (secret key): who to tell that the other member has rated a home (spec 7.4). */
			pending_rating_notices: {
				Args: { p_listing?: string | null };
				Returns: PendingRatingRecipient[];
			};
			/** Server only (secret key): who to tell that they were given a moving task (spec 7.4). */
			pending_move_task_notices: {
				Args: { p_plan?: string | null };
				Returns: PendingTaskRecipient[];
			};
			ask_opinion: { Args: { p_listing: string; p_stage: OpinionStage }; Returns: undefined };
			take_back_question: {
				Args: { p_listing: string; p_stage: OpinionStage };
				Returns: undefined;
			};
			give_opinion: {
				Args: {
					p_listing: string;
					p_stage: OpinionStage;
					p_answer: OpinionAnswer;
					p_words?: string | null;
				};
				Returns: undefined;
			};
			/** Renewal reminders for housing queues that are due now (spec 7.14). */
			pending_queue_reminders: {
				Args: never;
				Returns: PendingQueueReminderRecipient[];
			};
			record_vacancy_page: {
				Args: { p_landlord: string; p_hash: string; p_new: number; p_text: string | null };
				Returns: boolean;
			};
			vacancy_page_changes: {
				Args: { p_landlord: string };
				Returns: VacancyPageChangeSeen[];
			};
			pending_vacancy_page_notices: {
				Args: never;
				Returns: PendingVacancyPageRecipient[];
			};
			create_autofill_key: {
				Args: never;
				Returns: string;
			};
			/** Server only (secret key): null for a key that does not exist. */
			autofill_data: {
				Args: { p_key: string };
				Returns: AutofillData | null;
			};
			preview_summary: {
				Args: { p_fields: SummaryField[]; p_rent?: number | null };
				Returns: SummaryPayload;
			};
			create_shortlist: {
				Args: {
					p_name: string;
					p_greeting: string | null;
					p_days: number;
					p_language: Language;
					p_listing_ids: string[];
				};
				Returns: string;
			};
			/** The token of the link to one home's page: the one that works, or a new one. */
			share_home: {
				Args: { p_listing_id: string; p_name: string; p_language: Language; p_days: number };
				Returns: string;
			};
			create_model_link: {
				Args: {
					p_listing_id: string;
					p_plan_url: string;
					p_ratio: number;
					p_name: string;
					p_greeting: string;
					p_days: number;
					p_language: Language;
					p_show_ad: boolean;
				};
				Returns: string;
			};
			preview_model: {
				Args: { p_listing_id: string; p_plan_url: string };
				Returns: (SharedModelHome & { ad: string | null }) | null;
			};
			shared_model: {
				Args: { p_token: string; p_log?: boolean };
				Returns: SharedModelPayload | null;
			};
			preview_helper_page: {
				Args: { p_listing_id: string };
				Returns: HelperPayload | null;
			};
			create_helper_link: {
				Args: { p_listing_id: string; p_until: string; p_language: Language; p_label?: string };
				Returns: string;
			};
			extend_helper_link: {
				Args: { p_link_id: string; p_until: string };
				Returns: undefined;
			};
			shared_helper_page: {
				Args: { p_token: string; p_log?: boolean; p_listing_id?: string };
				/** `invite` is null while it is closed. */
				Returns:
					| (HelperPayload & {
							language: Language;
							invite: InvitePayload | null;
							/** It has been open and is not any more. */
							invite_closed: boolean;
							/** Friends can send photos now. */
							photos: boolean;
							/** The last part of the move is over. */
							moved: boolean;
					  })
					| null;
			};
			/** Opens the invite, and makes a link when none works: its id, else null. */
			open_move_invite: {
				Args: { p_listing_id: string; p_language: Language };
				Returns: string | null;
			};
			close_move_invite: { Args: { p_listing_id: string }; Returns: undefined };
			set_move_invite: {
				Args: {
					p_listing_id: string;
					p_times: InviteShowFrom;
					p_addresses: InviteShowFrom;
					p_addresses_to: InviteSettings['addresses_to'];
					p_names: boolean;
					p_keep_days: number;
					p_photos?: boolean;
				};
				Returns: undefined;
			};
			/** The household's own look, as it is on a day: to who just looks, or who comes to it all. */
			preview_move_invite: {
				Args: { p_listing_id: string; p_on: string; p_coming: boolean };
				Returns: InvitePayload | null;
			};
			save_move_helper: {
				Args: {
					p_listing_id: string;
					/** Null adds someone. */
					p_id: string | null;
					p_name: string;
					p_parts: string[];
					p_declined: boolean;
					p_note: string | null;
					/** By part; null leaves what was said before. */
					p_stays?: Record<string, MoveStay> | null;
				};
				Returns: string;
			};
			merge_move_helpers: { Args: { p_answer: string; p_added: string }; Returns: undefined };
			my_move_answer: { Args: { p_token: string; p_guest: string }; Returns: MoveAnswer | null };
			answer_move_invite: {
				Args: {
					p_token: string;
					p_guest: string;
					p_name: string;
					p_parts: string[];
					p_declined: boolean;
					p_note: string | null;
					/** The page said that others see the name. */
					p_named?: boolean;
					/** By part; null leaves what was said before. */
					p_stays?: Record<string, MoveStay> | null;
				};
				Returns: undefined;
			};
			take_move_job: {
				Args: { p_token: string; p_guest: string; p_job_id: string; p_take: boolean };
				Returns: undefined;
			};
			/** `p_take` and `p_leave` are things on the list "To buy", only what was changed. */
			save_move_brings: {
				Args: {
					p_token: string;
					p_guest: string;
					p_things: MoveThing[];
					p_own: string | null;
					p_food: string | null;
					p_take?: string[];
					p_leave?: string[];
				};
				Returns: undefined;
			};
			set_move_asks: {
				Args: {
					p_listing_id: string;
					p_asks: MoveThing[];
					p_food_question: string | null;
					p_again?: boolean;
				};
				Returns: undefined;
			};
			/** Null: they come in time after all. */
			say_move_late: {
				Args: { p_token: string; p_guest: string; p_part_id: string; p_minutes: number | null };
				Returns: undefined;
			};
			/** Null: the tick is taken back. */
			set_move_helper_here: {
				Args: { p_helper_id: string; p_part_id: string; p_here_at: string | null };
				Returns: undefined;
			};
			set_move_van: {
				Args: { p_listing_id: string; p_url: string | null };
				Returns: undefined;
			};
			/** Server only (secret key). */
			pending_move_lates: { Args: { p_plan?: string }; Returns: PendingMoveLate[] };
			name_move_helper: {
				Args: { p_token: string; p_guest: string; p_named: boolean };
				Returns: undefined;
			};
			/** Server only (secret key). */
			pending_helper_answers: { Args: Record<never, never>; Returns: PendingHelperAnswers[] };
			/** Server only (secret key). */
			/** Server only: who to tell, the evening before, to remind the friends. */
			pending_move_weather: { Args: { p_now?: string }; Returns: PendingMoveWeather[] };
			/** Server only (secret key): the towns to ask SMHI about. */
			pending_forecasts: {
				Args: Record<never, never>;
				Returns: { town_id: number; lat: number; lng: number }[];
			};
			/** The weather for the parts of the household's own move, by part. */
			move_forecasts: { Args: { p_listing_id: string }; Returns: Record<string, PartForecast> };
			pending_move_eves: { Args: { p_now?: string }; Returns: PendingMoveEve[] };
			pending_address_notices: { Args: Record<never, never>; Returns: PendingAddressNotice[] };
			/** Server only (secret key): a place for a friend's photo, or the one it has. */
			reserve_move_photo: {
				Args: { p_token: string; p_guest: string; p_id: string };
				Returns: { path: string; small_path: string; done: boolean };
			};
			/** Server only (secret key): the ids of what a browser has sent, also once the link has ended. */
			sent_move_photos: { Args: { p_token: string; p_guest: string }; Returns: string[] };
			/** Server only (secret key): who to tell that friends' photos wait to be looked at. */
			pending_photo_notices: { Args: { p_now?: string }; Returns: PendingPhotoNotice[] };
			/** All saved photos of the household's own move, and its numbers; null without a plan. */
			preview_move_recap: {
				Args: { p_listing_id: string };
				Returns: { photos: RecapPhoto[]; numbers: RecapNumbers; all_boxes: number } | null;
			};
			/** One line of what the move costs, as the member's form has it (spec 7.19). */
			save_move_cost: {
				Args: {
					p_listing_id: string;
					p_kind: MoveCostKind;
					p_id: string | null;
					p_home_of: string | null;
					p_name: string | null;
					p_amount: number | null;
					p_old_rent: number | null;
					p_paid_amount: number | null;
					p_payer: 'member' | 'both' | 'friend' | null;
					p_payer_id: string | null;
					p_payer_helper: string | null;
					p_payer_name: string | null;
					p_seen: string | null;
				};
				Returns: undefined;
			};
			remove_move_cost: {
				Args: { p_listing_id: string; p_id: string; p_seen: string };
				Returns: undefined;
			};
			/** How many lines were settled; p_repaid_by is who paid a friend back. */
			settle_move_costs: {
				Args: {
					p_listing_id: string;
					p_ids: string[];
					p_sum: number;
					p_repaid_by: string | null;
				};
				Returns: number;
			};
			unsettle_move_costs: {
				Args: { p_listing_id: string; p_ids: string[]; p_whole: boolean };
				Returns: undefined;
			};
			/** Server only (secret key). */
			pending_cost_names: { Args: { p_now?: string }; Returns: PendingCostNames[] };
			save_move_recap: {
				Args: {
					p_listing_id: string;
					p_photo_ids: string[];
					p_cover_id: string | null;
					p_greeting: string;
					p_language: Language;
					p_show_numbers: boolean;
				};
				Returns: undefined;
			};
			extend_move_recap: { Args: { p_listing_id: string }; Returns: undefined };
			shared_move_recap: {
				Args: { p_token: string; p_log?: boolean };
				Returns: SharedMoveRecap | null;
			};
			/** Server only (secret key): the files of a photo on a recap that works. */
			shared_recap_photo: {
				Args: { p_token: string; p_photo: string };
				Returns: { path: string; small_path: string }[];
			};
			/** Server only (secret key): how many photos that nobody saved were deleted. */
			prune_move_photos: { Args: Record<never, never>; Returns: number };
			/** Server only (secret key): how many people were deleted. */
			prune_move_helpers: { Args: Record<never, never>; Returns: number };
			shared_shortlist: {
				Args: { p_token: string; p_log?: boolean };
				Returns: SharedShortlistPayload | null;
			};
			shared_summary: {
				Args: { p_token: string; p_kind?: 'page' | 'pdf' };
				Returns: SharedSummaryPayload | null;
			};
			/** Where a photo on one home's shared page is in Storage (service role only). */
			shared_home_photo: {
				Args: { p_token: string; p_photo: string };
				Returns: { path: string; small_path: string }[];
			};
			/** Whether the caller is to read this floor plan now (service role only). */
			/** Windows, doors and rooms in one go; null leaves what there is (spec 7.21). */
			save_plan_openings: {
				Args: {
					p_listing_id: string;
					p_plan_url: string;
					p_windows: Json | null;
					p_doors: Json | null;
					p_rooms: Json | null;
				};
				Returns: undefined;
			};
			claim_plan_reading: {
				Args: { p_listing_id: string; p_plan_url: string };
				Returns: boolean;
			};
			/** Homes with a plan nobody has read, per member with furniture (spec 7.21). */
			pending_plan_readings: {
				Args: never;
				Returns: PendingPlanRecipient[];
			};
			plans_without_ratio: {
				Args: { p_limit: number };
				Returns: string[];
			};
			set_plan_ratio: {
				Args: { p_plan_url: string; p_ratio: number };
				Returns: undefined;
			};
			claim_plan_photos: {
				Args: { p_listing_id: string; p_plan_url: string; p_photos_hash: string };
				Returns: boolean;
			};
			claim_plan_materials: {
				Args: { p_listing_id: string; p_plan_url: string; p_photos_hash: string };
				Returns: boolean;
			};
			/** Whether AI may be used (the admins' off switch); true unless switched off. */
			ai_switched_on: {
				Args: never;
				Returns: boolean;
			};
			admin_source_pauses: {
				Args: never;
				Returns: SourcePause[];
			};
			admin_source_status: {
				Args: never;
				Returns: SourceStatusRow[];
			};
			admin_usage: {
				Args: never;
				Returns: AdminUsage;
			};
			record_api_usage: {
				Args: { p_service: ApiService; p_calls?: number };
				Returns: undefined;
			};
			admin_pause_source: {
				Args: { p_source: string; p_reason?: string | null };
				Returns: undefined;
			};
			admin_resume_source: {
				Args: { p_source: string };
				Returns: undefined;
			};
			admin_set_ai_enabled: {
				Args: { p_enabled: boolean };
				Returns: undefined;
			};
			admin_ai_overview: {
				Args: never;
				Returns: AdminAiOverview;
			};
			admin_ai_queue: {
				Args: { p_limit?: number };
				Returns: AdminAiQueue;
			};
			admin_find_listings: {
				Args: { p_query: string };
				Returns: AdminListing[];
			};
			admin_remove_listing: {
				Args: { p_listing: string };
				Returns: undefined;
			};
			admin_restore_listing: {
				Args: { p_listing: string };
				Returns: undefined;
			};
			admin_correct_listing: {
				Args: {
					p_listing: string;
					p_address: string | null;
					p_lat: number | null;
					p_lng: number | null;
				};
				Returns: undefined;
			};
			admin_split_listing_source: {
				Args: { p_source: string };
				Returns: string;
			};
			is_admin: {
				Args: never;
				Returns: boolean;
			};
			admin_overview: {
				Args: never;
				Returns: AdminHousehold[];
			};
			admin_accounts: {
				Args: never;
				Returns: AdminAccount[];
			};
			claim_first_admin: {
				Args: { p_user: string };
				Returns: boolean;
			};
			admin_invitations: {
				Args: never;
				Returns: AdminInvitation[];
			};
			admin_cancel_invitation: {
				Args: { p_email: string };
				Returns: { result: 'deleted' } | { result: 'account'; user_id: string };
			};
			admin_actions: { Args: { p_limit?: number; p_offset?: number }; Returns: AdminAction[] };
			admin_admins: {
				Args: never;
				Returns: AdminUser[];
			};
			admin_add_admin: {
				Args: { p_email: string };
				Returns: string;
			};
			admin_remove_admin: {
				Args: { p_user: string };
				Returns: undefined;
			};
			admin_health: {
				Args: never;
				Returns: AdminDatabaseHealth;
			};
			admin_create_household: {
				Args: { p_name: string; p_email: string };
				Returns: { household_id: string; result: 'invited' | 'joined' };
			};
			admin_remove_household: {
				Args: { p_household: string };
				Returns: undefined;
			};
			admin_add_search_area: {
				Args: {
					p_household: string;
					p_name: string;
					p_center_lat: number;
					p_center_lng: number;
					p_qasa_area: string | null;
					p_landlords: string[];
					p_town_id: number | null;
				};
				Returns: string;
			};
			/** Edits any household's search area in place (issue #117). */
			admin_update_search_area: {
				Args: {
					p_area: string;
					p_name: string;
					p_center_lat: number;
					p_center_lng: number;
					p_qasa_area: string | null;
					p_landlords: string[];
					p_town_id: number | null;
				};
				Returns: undefined;
			};
			admin_remove_search_area: {
				Args: { p_area: string };
				Returns: undefined;
			};
			/** Travel times by one mode to the chosen places (all own places when empty), per listing. */
			commute_minutes: {
				Args: { p_mode: TravelMode; p_places?: string[]; p_listings?: string[] | null };
				Returns: { listing_id: string; minutes: (number | null)[] }[];
			};
			/** The other member's scoring preferences, for the compare page (spec 6, 7.3). */
			compare_preferences: {
				Args: never;
				Returns: ComparePreferences[];
			};
			/** The household's ratings of these listings; the other member's values only once the caller has rated or was not there (spec 7.15). */
			/** Server only (secret key): live listings without a current AI summary. */
			pending_listing_summaries: {
				Args: { p_limit?: number };
				Returns: PendingListingSummary[];
			};
			/** Listings whose condition is to be rated (issue #18). */
			pending_listing_conditions: {
				Args: { p_limit?: number; p_photos?: number };
				Returns: PendingListingCondition[];
			};
			listing_text_hash: {
				Args: { p_title: string | null; p_description: string | null };
				Returns: string;
			};
			/**
			 * The median rent per m² of fetched homes like one of the household's, and how many
			 * (spec 7.2). No row when there are too few to say.
			 */
			rent_comparison: {
				Args: { p_listing: string };
				Returns: {
					median_per_m2: number;
					low_per_m2: number;
					high_per_m2: number;
					homes: number;
				}[];
			};
			/** The household's own homes the comparison calls alike, at most five. */
			similar_listings: {
				Args: { p_listing: string };
				Returns: {
					id: string;
					title: string | null;
					address: string | null;
					rooms: number | null;
					size_m2: number;
					rent_sek: number;
					removed_at: string | null;
				}[];
			};
			listing_ratings: {
				Args: { p_listings: string[] };
				Returns: ListingRatingView[];
			};
			/** Server only (secret key): addresses of homes without a position to look up (spec 5). */
			pending_geocodes: {
				Args: { p_limit?: number };
				Returns: {
					address_key: string;
					town_key: string;
					address: string;
					area: string | null;
					municipality: string | null;
					town_lat: number | null;
					town_lng: number | null;
				}[];
			};
			/** Server only (secret key): saves a looked-up address (nulls: not found). */
			save_geocoded_address: {
				Args: {
					p_address_key: string;
					p_town_key: string;
					p_lat: number | null;
					p_lng: number | null;
				};
				Returns: number;
			};
			/** Server only (secret key): listings missing a travel time, per mode. */
			pending_commute_times: {
				Args: { p_household?: string | null; p_listing?: string | null; p_limit?: number };
				Returns: {
					listing_id: string;
					household_id: string;
					lat: number;
					lng: number;
					mode: Exclude<TravelMode, 'transit'>;
				}[];
			};
			/** What is saved around one of the household's listings (spec 7.18); nulls before the first lookup. */
			listing_surroundings: {
				Args: { p_listing: string };
				Returns: {
					cell_lat: number;
					cell_lng: number;
					features: MapFeature[] | null;
					fetched_at: string | null;
					attempted_at: string | null;
				}[];
			};
			/** What is saved outside one of the household's homes (spec 7.21); nulls before the first lookup. */
			listing_outside: {
				Args: { p_listing: string };
				Returns: {
					cell_lat: number;
					cell_lng: number;
					outside: Outside | null;
					fetched_at: string | null;
					attempted_at: string | null;
				}[];
			};
			/** Server only (secret key): places to look up next (spec 7.18). */
			pending_surroundings: {
				Args: { p_limit?: number };
				Returns: { cell_lat: number; cell_lng: number }[];
			};
			/** Server only (secret key): home and own place pairs without a current bus and train time. */
			pending_transit_times: {
				Args: { p_listing?: string | null; p_limit?: number };
				Returns: {
					listing_id: string;
					place_id: string;
					from_lat: number;
					from_lng: number;
					to_lat: number;
					to_lng: number;
					arrive_by: string;
				}[];
			};
			/** Server only (secret key): an external API's calls so far this UTC month. */
			api_usage_this_month: {
				Args: { p_service: ApiService };
				Returns: number;
			};
			search_towns: {
				Args: { p_query: string };
				Returns: Database['public']['Tables']['town']['Row'][];
			};
			suggest_landlord: {
				Args: { p_name: string; p_municipality: string; p_website: string | null };
				Returns: string;
			};
			admin_save_landlord: {
				Args: {
					p_id: string;
					p_name: string;
					p_municipality: string;
					p_website: string | null;
					p_new: boolean;
					p_vacancy_url?: string | null;
					/** Left out, the queue stays as it is. */
					p_queue?: LandlordQueue;
					p_queue_url?: string | null;
					p_queue_renew_months?: number | null;
					p_queue_costs?: boolean;
				};
				Returns: undefined;
			};
			/** What the signed-in member does not want suggested (spec 7.14). */
			set_queue_suggestion_hidden: {
				Args: { p_landlord: string; p_hidden: boolean };
				Returns: undefined;
			};
			admin_remove_landlord: {
				Args: { p_id: string };
				Returns: undefined;
			};
			admin_landlord_usage: {
				Args: never;
				Returns: Record<string, number>;
			};
			admin_vacancy_pages: {
				Args: never;
				Returns: Record<string, AdminVacancyPage>;
			};
			admin_landlord_suggestions: {
				Args: never;
				Returns: AdminLandlordSuggestion[];
			};
			admin_add_suggested_landlord: {
				Args: {
					p_suggestion: string;
					p_id: string;
					p_name: string;
					p_municipality: string;
					p_website: string | null;
					p_existing?: boolean;
				};
				Returns: undefined;
			};
			admin_decline_landlord_suggestion: {
				Args: { p_suggestion: string };
				Returns: undefined;
			};
		};
		Enums: { [_ in never]: never };
		CompositeTypes: { [_ in never]: never };
	};
};

export type Profile = Database['public']['Tables']['profile']['Row'];
export type Household = Database['public']['Tables']['household']['Row'];
/** What public.compare_preferences() returns: only what the score is computed from. */
export type ComparePreferences = Pick<
	UserPreferences,
	| 'user_id'
	| 'weight_price'
	| 'weight_size'
	| 'weight_freshness'
	| 'weight_condition'
	| 'weight_outdoor'
	| 'weight_distance'
	| 'weight_move_in'
	| 'weight_commute'
	| 'commute_mode'
	| 'commute_target_min'
	| 'commute_max_min'
	| 'commute_place_ids'
	| 'rent_min'
	| 'rent_max'
	| 'over_budget_pct'
	| 'include_utilities'
	| 'radius_km'
	| 'rooms_min'
	| 'rooms_max'
	| 'target_move_in'
	| 'second_hand'
	| 'second_hand_min_months'
>;
/** Whether second-hand homes count for a member: always, never, or for a long enough let. */
export type SecondHandWish = 'yes' | 'no' | 'min_months';
export type UserPreferences = Database['public']['Tables']['user_preferences']['Row'];
export type HouseholdInvitation = Database['public']['Tables']['household_invitation']['Row'];
export type Listing = Database['public']['Tables']['listing']['Row'];
export type ListingSource = Database['public']['Tables']['listing_source']['Row'];
export type ListingImage = Database['public']['Tables']['listing_image']['Row'];
export type ListingStatus = Database['public']['Tables']['listing_status']['Row'];
export type ListingNote = Database['public']['Tables']['listing_note']['Row'];
export type PushSubscriptionRow = Database['public']['Tables']['push_subscription']['Row'];
export type Alert = Database['public']['Tables']['alert']['Row'];
export type PlanReadingRow = Database['public']['Tables']['plan_reading']['Row'];
export type PlanPhotoReadingRow = Database['public']['Tables']['plan_photo_reading']['Row'];
export type PlanMaterialsReadingRow = Database['public']['Tables']['plan_materials_reading']['Row'];
export type MessageTemplateRow = Database['public']['Tables']['message_template']['Row'];
export type SearchAreaRow = Database['public']['Tables']['search_area']['Row'];
export type PlaceRow = Database['public']['Tables']['place']['Row'];
export type CommuteTimeRow = Database['public']['Tables']['commute_time']['Row'];
export type AlertRun = Database['public']['Tables']['alert_run']['Row'];
export type ScrapeRun = Database['public']['Tables']['scrape_run']['Row'];
export type ShareLink = Database['public']['Tables']['share_link']['Row'];
export type TownRow = Database['public']['Tables']['town']['Row'];
export type LandlordRow = Database['public']['Tables']['landlord']['Row'];
export type LandlordSuggestion = Database['public']['Tables']['landlord_suggestion']['Row'];

/** What a reminder is about (spec 7.7). */
export type ReminderKind = 'deadline' | 'viewing' | 'saved' | 'removed' | 'answer' | 'follow_up';

/** What an in-app notification is about: an alert, a reminder, or a summary of several. */
export type NotificationKind =
	| 'alert'
	| 'alert_summary'
	| ReminderKind
	| 'reminder_summary'
	/** A housing queue to renew (spec 7.14). */
	| 'queue'
	/** The other member left the household (spec 7.1). */
	| 'member_left'
	/** A followed landlord's vacancy page changed without a new listing (issue #51). */
	| 'vacancy_page'
	/** The daily digest of new listings (spec 7.4). */
	| 'digest'
	/** The person was invited or added to a household (spec 7.1). */
	| 'household_changed'
	/** A moving-plan task whose date is near (spec 7.19). */
	| 'move'
	/** The other member changed a listing's status or booked a viewing (spec 7.4). */
	| 'status_change'
	/** A source changed a followed home's rent or dates, or lists it again (spec 7.4). */
	| 'listing_change'
	| 'note'
	/** The other member asks what the member thinks of a home (spec 7.4). */
	| 'question'
	/** The other member has answered such a question. */
	| 'opinion'
	/** Friends have answered the invite to help with the move (spec 7.19). */
	| 'helper_answer'
	/** The other member has given the member a task of the moving plan (spec 7.19). */
	| 'task_given'
	/** The other member has rated a home after a viewing. */
	| 'rating';

export type NotificationRow = {
	id: string;
	user_id: string;
	kind: NotificationKind;
	listing_id: string | null;
	title: string;
	body: string;
	url: string;
	created_at: string;
	/** Seen in the list, or opened. */
	read_at: string | null;
	/** It, or the page it leads to, was opened (spec 7.4). */
	opened_at: string | null;
	/** The change its title tells; only for `listing_change`. */
	change_id: string | null;
};

/** One entry of public.pending_reminders(): a member and the listings that may need a reminder. */
export type PendingReminderRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<
		UserPreferences,
		| 'quiet_hours_start'
		| 'quiet_hours_end'
		| 'time_zone'
		| 'reminder_hours_before'
		| 'reminder_saved_days'
		| 'reminder_follow_up_days'
	>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	listings: (Pick<
		Listing,
		| 'id'
		| 'title'
		| 'address'
		| 'area'
		| 'rent_sek'
		| 'rooms'
		| 'closes_at'
		| 'removed_at'
		| 'kept_waiting_at'
	> & {
		sources: string[];
		/** The latest letter saved as sent, for a home applied for. */
		letter_at: string | null;
		/** The current status and when it was set. */
		status: ListingStatusName;
		status_at: string;
		viewing_at: string | null;
		answer_by: string | null;
		/** The reminders already sent to this member about the listing. */
		sent: { kind: ReminderKind; target_at: string; lead_hours: number }[];
	})[];
};

/** One change a source made to a home (spec 7.2, 7.4). */
export type ListingChangeRow = {
	id: string;
	listing_id: string;
	household_id: string;
	/** 'returned': a home removed for a day or more is listed again. */
	field: 'rent_sek' | 'available_from' | 'closes_at' | 'returned';
	/** Kronor or a date (YYYY-MM-DD); for a home that is back, when it was removed. */
	old_value: string;
	/** Null for a home that is back. */
	new_value: string | null;
	changed_at: string;
};

/** One entry of public.pending_listing_changes(): a member and the homes that changed. */
export type PendingChangeRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	homes: {
		listing: Pick<Listing, 'id' | 'title' | 'address' | 'area' | 'rent_sek' | 'rooms'>;
		/** Oldest first. */
		changes: Omit<ListingChangeRow, 'listing_id' | 'household_id'>[];
	}[];
};

/** One entry of public.pending_status_notices(): a member and what the other member changed. */
export type PendingStatusRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<
		UserPreferences,
		'quiet_hours_start' | 'quiet_hours_end' | 'time_zone' | 'notify_status_changes'
	>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	/** One per listing: its latest status, and the one the member last knew. */
	changes: {
		notices: { status_id: string; created_at: string }[];
		listing: Pick<Listing, 'id' | 'title' | 'address' | 'area' | 'rent_sek' | 'rooms'>;
		changed_by_name: string | null;
		status: ListingStatusName;
		viewing_at: string | null;
		answer_by: string | null;
		before: { status: ListingStatusName; viewing_at: string | null; answer_by: string | null };
	}[];
};

/** One entry of public.pending_note_notices(): a member and what the other member wrote. */
export type PendingNoteRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	/** One per listing: its notes not yet told, oldest first. */
	homes: {
		/** `body` is null for an impression the member may not read yet (spec 7.15). */
		notices: { note_id: string; created_at: string; body: string | null }[];
		listing: Pick<Listing, 'id' | 'title' | 'address' | 'area'>;
		author_name: string | null;
	}[];
};

/** What is asked about a home follows where it is: see it, go on after the viewing, or take the offer (spec 7.3). */
export type OpinionStage = 'see' | 'go_on' | 'offer';
export type OpinionAnswer = 'yes' | 'unsure' | 'no';

export type ListingOpinionRow = {
	listing_id: string;
	household_id: string;
	/** Whose opinion it is. */
	user_id: string;
	stage: OpinionStage;
	answer: OpinionAnswer | null;
	words: string | null;
	answered_at: string | null;
	/** The latest question to this member; open until they answer after it. */
	asked_by: string | null;
	asked_at: string | null;
	noticed_at: string | null;
};

export type OpinionNoticeRow = {
	listing_id: string;
	stage: OpinionStage;
	user_id: string;
	kind: 'question' | 'opinion';
	created_at: string;
};

/** One entry of public.pending_opinion_notices(): a member, and what they are asked or answered. */
export type PendingOpinionRecipient = Omit<PendingNoteRecipient, 'homes'> & {
	items: (Pick<OpinionNoticeRow, 'kind' | 'stage' | 'created_at'> & {
		listing: Pick<Listing, 'id' | 'title' | 'address' | 'area' | 'rent_sek' | 'rooms'>;
		other_name: string | null;
		/** Null for a question. */
		answer: OpinionAnswer | null;
		words: string | null;
	})[];
};

/** The columns of a housing queue that members set (spec 7.14). */
export type HousingQueueFields = {
	/** The landlord in the catalog, when the queue is one of theirs. */
	landlord_id?: string | null;
	/** The queue's name when it is not in the catalog. */
	name?: string | null;
	/** The login page; https only. */
	url?: string | null;
	/** Null when the queue never needs renewing. */
	renew_every_months?: number | null;
	/** Known to need no renewal; false without an interval means nobody knows. */
	never_renew?: boolean;
	/** Null means joined_on. */
	last_renewed_on?: string | null;
	note?: string | null;
};

export type HousingQueueRow = Required<HousingQueueFields> & {
	id: string;
	household_id: string;
	/** Whose queue it is. */
	user_id: string;
	joined_on: string;
	created_at: string;
	updated_at: string;
};

/** What a moving task is about (spec 7.19); 'custom' is a member's own. */
export type MoveTaskKind =
	| 'notice'
	| 'contract'
	| 'sorting'
	| 'movers'
	| 'electricity'
	| 'broadband'
	| 'packing'
	| 'insurance'
	| 'mail'
	| 'furnishing'
	| 'cleaning'
	| 'prepare'
	| 'handover'
	| 'photos'
	| 'registration'
	| 'keys'
	| 'boxes'
	| 'custom';

export type MovePlanRow = {
	id: string;
	household_id: string;
	listing_id: string;
	move_in_on: string;
	/** In full, as the household wrote it; null until then. */
	new_address: string | null;
	created_by: string | null;
	created_at: string;
	updated_at: string;
};

/** The columns of a moving task that members set (spec 7.19). */
export type MoveTaskFields = {
	/** Null shows the kind's own title. */
	title?: string | null;
	due_on?: string | null;
	/** Changed by hand: the date stays when the move-in date moves. */
	due_changed?: boolean;
	/** When on that day, "09:00:00" as the database gives it; null for any time. */
	at_time?: string | null;
	/** Null means both members. */
	assignee_id?: string | null;
	note?: string | null;
};

/** Someone to call about the move (spec 7.19); deleted 90 days after it. */
export type MoveContactRow = {
	id: string;
	household_id: string;
	plan_id: string;
	name: string;
	/** Compact, as `parsePhone()` gives it. */
	phone: string | null;
	email: string | null;
	/** What they are, in the household's words. */
	role: string | null;
	created_at: string;
};

export type MoveTaskRow = Required<MoveTaskFields> & {
	id: string;
	household_id: string;
	plan_id: string;
	kind: MoveTaskKind;
	due_set_at: string;
	/** Whose old home the task is about; null when both leave it, or it is about none. */
	home_of: string | null;
	/** The notice period of the rented home the task is about, if any. */
	notice_months: number | null;
	done_at: string | null;
	/** Who ticked it, set by the database; null for old ticks. */
	done_by: string | null;
	contact_id: string | null;
	/** What came of the latest call, while the task is open. */
	call_result: 'waiting' | 'no_answer' | null;
	called_at: string | null;
	called_by: string | null;
	/** While waiting for an answer: the day to get in touch again. */
	follow_up_on: string | null;
	created_at: string;
	updated_at: string;
};

/** The rooms of a move-in inspection (spec 7.19); 'other' is a member's own. */
export type InspectionRoomKind =
	'hall' | 'kitchen' | 'bathroom' | 'living_room' | 'bedroom' | 'other';

/** A task of a new plan, as create_move_plan() takes it. */
export type NewMoveTask = Pick<
	MoveTaskRow,
	'kind' | 'due_on' | 'assignee_id' | 'home_of' | 'notice_months'
>;

/** One entry of public.pending_move_reminders(): a member and their moving tasks with reminders due. */
export type PendingMoveReminderRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	tasks: (Pick<MoveTaskRow, 'id' | 'kind' | 'title' | 'home_of'> & {
		due_on: string;
		/** The name of whoever `home_of` is. */
		home_name: string | null;
		/** The home of the plan, which its page belongs to. */
		listing_id: string;
		/** It is the day to get in touch again after a call, which `due_on` then is. */
		follow_up?: boolean;
		/** Who the task is about, if anyone. */
		contact?: string | null;
		/** For the task about the last boxes: how many are still closed. */
		boxes_left?: number;
		/** Every reminder for this date that has come and was not sent, largest first. */
		lead_days: number[];
	})[];
};

/** The values of a rating after a viewing, 1 to 5 each (spec 7.15). */
export type ListingRatingFields = {
	overall?: number | null;
	light?: number | null;
	layout?: number | null;
	condition?: number | null;
	kitchen_bath?: number | null;
	noise?: number | null;
	neighbourhood?: number | null;
	/** Balcony or garden. */
	outdoor?: number | null;
	storage?: number | null;
	comment?: string | null;
};

export type ListingRatingRow = Required<ListingRatingFields> & {
	listing_id: string;
	household_id: string;
	user_id: string;
	updated_at: string;
	/** The member was not at the viewing, so there are no values. */
	not_there: boolean;
};

export type MoveTaskNoticeRow = {
	task_id: string;
	user_id: string;
	given_by: string;
	created_at: string;
};

/** One entry of public.pending_move_task_notices(): a member, and the tasks the other one gave them. */
export type PendingTaskRecipient = Omit<PendingStatusRecipient, 'changes'> & {
	items: {
		created_at: string;
		given_by: string;
		other_name: string | null;
		listing_id: string;
		task: Pick<MoveTaskRow, 'id' | 'kind' | 'title' | 'due_on' | 'home_of'> & {
			home_name: string | null;
		};
	}[];
};

export type RatingNoticeRow = { listing_id: string; user_id: string; created_at: string };

/** One entry of public.pending_rating_notices(): a member, and the homes the other one has rated. */
export type PendingRatingRecipient = Omit<PendingStatusRecipient, 'changes'> & {
	items: {
		created_at: string;
		listing: Pick<Listing, 'id' | 'title' | 'address' | 'area' | 'rent_sek' | 'rooms'>;
		other_name: string | null;
		/** What the member has said themselves; null when they have yet to rate. */
		mine: 'rated' | 'not_there' | null;
	}[];
};

/** One row of public.listing_ratings(): values are null unless `revealed`. */
export type ListingRatingView = Required<ListingRatingFields> & {
	listing_id: string;
	user_id: string;
	/** The caller's own rating. */
	own: boolean;
	/** False for the other member's rating while the caller has not rated, or said they were not there. */
	revealed: boolean;
	updated_at: string;
	/** Never hidden: the member was not at the viewing and has no values. */
	not_there: boolean;
};

/** One entry of public.pending_queue_reminders(): a member and their queues with reminders due. */
export type PendingQueueReminderRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	queues: {
		id: string;
		/** The catalog landlord's name, or the queue's own. */
		name: string;
		url: string | null;
		/** The renewal date, "2027-01-15". */
		due_on: string;
		/** Every reminder for this date that has come and was not sent (30, 7, 0, -7), largest first. */
		lead_days: number[];
	}[];
};

/** One entry of public.pending_vacancy_page_notices(): a member and the vacancy page changes to hear about. */
export type PendingVacancyPageRecipient = {
	user_id: string;
	language: Language;
	preferences: Pick<UserPreferences, 'quiet_hours_start' | 'quiet_hours_end' | 'time_zone'>;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	changes: {
		id: string;
		landlord_id: string;
		/** The landlord's name. */
		landlord: string;
		detected_at: string;
		/** The AI sentence about what changed (issue #160), or null. */
		summary_sv: string | null;
		summary_en: string | null;
	}[];
};

/** One entry of public.vacancy_page_changes(): a change the member was told about. */
export type VacancyPageChangeSeen = {
	detected_at: string;
	summary_sv: string | null;
	summary_en: string | null;
};

/** One landlord's vacancy page in public.admin_vacancy_pages(). */
export type AdminVacancyPage = {
	/** When the page was last read, and when its text last changed. */
	checked_at: string;
	changed_at: string;
	/** Changes without a new listing in the last 30 days. */
	changes: number;
	last_change_at: string | null;
};

/** One entry of public.pending_alerts(): a member and the new listings to consider. */
export type PendingAlertRecipient = {
	user_id: string;
	/** The household's search areas, for the distance factor and radius filter. */
	areas: Pick<SearchAreaRow, 'name' | 'center_lat' | 'center_lng'>[];
	language: Language;
	preferences: UserPreferences;
	subscriptions: Pick<PushSubscriptionRow, 'id' | 'endpoint' | 'p256dh' | 'auth'>[];
	listings: (Pick<
		Listing,
		| 'id'
		| 'title'
		| 'description'
		| 'address'
		| 'area'
		| 'lat'
		| 'lng'
		| 'rooms'
		| 'rent_sek'
		| 'utilities_sek'
		| 'balcony'
		| 'garden'
		| 'build_year'
		| 'renovation_year'
		| 'available_from'
		| 'available_to'
		| 'contract_type'
		| 'first_seen_at'
	> & {
		sources: Pick<ListingSource, 'source' | 'posted_at'>[];
		/** The household's flag and dismissed signs (spec 7.9). */
		scam_flags?: { sign: string | null }[];
		/** Filled in by the server for the commute factor; not from pending_alerts(). */
		commute?: (number | null | undefined)[] | null;
		/** Filled in by the server from the AI rating or the keyword rule (issue #18). */
		condition?: number | 'good' | 'poor' | null;
	})[];
};

/** One entry of public.pending_plan_readings(): a member and the homes with unread plans. */
export type PendingPlanRecipient = Pick<
	PendingAlertRecipient,
	'user_id' | 'areas' | 'preferences'
> & {
	listings: (PendingAlertRecipient['listings'][number] & {
		/** The household saved it, or came further with it. */
		saved: boolean;
		/** `known`: read for another household, so it costs no call. */
		plans: { url: string; known: boolean }[];
	})[];
};

/** One entry of public.pending_digests(): a member whose digest is due, and the new listings. */
export type PendingDigestRecipient = Omit<PendingAlertRecipient, 'listings'> & {
	/** The digest time it is for. */
	slot_at: string;
	/** Listings first seen from here are new. */
	since: string;
	listings: PendingAlertRecipient['listings'];
};

/** A thing to ask about before applying, from the AI summary (issue #55). */
export type ListingRedFlag = {
	sv: string;
	en: string;
	quote: string | null;
	/** The warning sign the point is about, when the model named one (spec 7.9). */
	sign?: string | null;
};

export type ListingSummaryRow = {
	listing_id: string;
	/** listing_text_hash() of the title and description it was made from. */
	text_hash: string;
	summary_sv: string;
	summary_en: string;
	red_flags: ListingRedFlag[];
	/** Signs of a scam the model found; null when the home was not checked (spec 7.9). */
	warning_signs: AiSign[] | null;
	model: string;
	created_at: string;
};

export type PendingListingSummary = {
	id: string;
	title: string | null;
	description: string | null;
	type: ListingType;
	area: string | null;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	available_from: string | null;
	available_to: string | null;
	contract_type: ContractType;
	furnished: boolean | null;
	text_hash: string;
	/** Whether the home is checked for signs of a scam (spec 7.9). */
	check_signs: boolean;
	/** Its summary is current and only the check is missing. */
	check_only: boolean;
	/** First seen in the last day. */
	is_new: boolean;
};

/** How new or worn a home is, as the AI rated it (issue #18). */
export type ConditionLevel = 'as_new' | 'good' | 'worn' | 'poor' | 'unknown';

export type ListingConditionRow = {
	listing_id: string;
	/** listing_text_hash() of the title and description it was made from. */
	text_hash: string;
	/** Hash of the photo addresses it was made from. */
	photos_hash: string;
	level: ConditionLevel;
	reason_sv: string;
	reason_en: string;
	/** The listing's own words it rests on. */
	phrases: string[];
	/** The photos it rests on, numbered from 1. */
	photos: number[];
	model: string;
	created_at: string;
};

/** One row of pending_listing_conditions(): a listing to rate, with its first photos. */
export type PendingListingCondition = {
	id: string;
	title: string | null;
	description: string | null;
	type: ListingType;
	build_year: number | null;
	renovation_year: number | null;
	photos: string[];
	text_hash: string;
	photos_hash: string;
};

/** A listing as admins look it up (admin_find_listings(), issue #121). Never its household. */
export type AdminListing = {
	id: string;
	title: string | null;
	address: string | null;
	area: string | null;
	lat: number | null;
	lng: number | null;
	position_looked_up: boolean;
	/** What an admin corrected: the source's address, and the new address, position or both. */
	correction: {
		from: string | null;
		address: string | null;
		lat: number | null;
		lng: number | null;
	} | null;
	type: ListingType;
	rooms: number | null;
	size_m2: number | null;
	rent_sek: number | null;
	entered_by_hand: boolean;
	first_seen_at: string;
	last_seen_at: string;
	removed_at: string | null;
	removed_by_admin_at: string | null;
	sources: {
		id: string;
		source: string;
		external_id: string;
		url: string | null;
		first_seen_at: string;
		last_seen_at: string | null;
		removed_at: string | null;
	}[];
	/** How many households have the same home (the same source and external id). */
	households: number;
};

/** Why a fetch run was skipped (scrape_run.skipped, issue #120). */
export type ScrapeRunSkipped = 'paused' | 'busy';

/** A listing source an admin paused (admin_source_pauses(), issue #120). */
export type SourcePause = { source: string; reason: string | null; paused_at: string };

/**
 * How a listing source is doing (admin_source_status()): its latest run that
 * was not skipped, when it last worked, and the failures since then.
 */
export type SourceStatusRow = {
	source: string;
	last_run_at: string;
	last_error: string | null;
	last_ok_at: string | null;
	failures_in_row: number;
	failing_since: string | null;
};

/** An external API whose calls are counted per day (api_usage, issue #123). */
export type ApiService = 'ors_matrix' | 'ors_geocode' | 'resrobot_trip';

/** The admin overview's usage numbers (admin_usage(), issue #123). */
export type AdminUsage = {
	/** Accounts created per week (the Monday, yyyy-mm-dd), the last 8 weeks, oldest first. */
	signups: { week: string; count: number }[];
	households: number;
	active_7d: number;
	active_30d: number;
	members: number;
	push_members: number;
	push_subscriptions: number;
	/** Calls per service and UTC day (yyyy-mm-dd), the last 7 days, newest first. */
	api: { service: ApiService; day: string; calls: number }[];
	/** Calls per service so far this UTC month. */
	api_month: { service: ApiService; calls: number }[];
	/** All photos in Storage. The app before the migration gives none. */
	storage_bytes?: number;
};

/** The admin AI page's numbers (admin_ai_overview()). */
export type AdminAiOverview = {
	enabled: boolean;
	updated_at: string | null;
	summaries_24h: number;
	summaries_7d: number;
	summaries_total: number;
	pending: number;
};

/** The admin AI page's queue and latest summaries (admin_ai_queue()). */
export type AdminAiQueue = {
	/** Live listings waiting for a summary, in the hourly run's order. */
	queue: {
		id: string;
		title: string | null;
		area: string | null;
		first_seen_at: string;
		/** True when the listing has a summary made from older text. */
		changed: boolean;
	}[];
	/** The latest summaries made, newest first. */
	recent: {
		id: string;
		title: string | null;
		area: string | null;
		created_at: string;
		model: string;
		/** How many things to ask about it found. */
		flags: number;
	}[];
};
