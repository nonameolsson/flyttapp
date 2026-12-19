// Types for the tables and functions in supabase/migrations.
// Written by hand in the shape `supabase gen types typescript` produces;
// regenerate with `npx supabase gen types typescript --local` once a local
// stack is running, and keep the file in step with new migrations.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Language = 'sv' | 'en';

export type ListingType = 'apartment' | 'house' | 'room' | 'other';
export type ContractType = 'first_hand' | 'second_hand' | 'unknown';
export type FetchedSourceName = 'qasa' | 'simrishamns_bostader' | 'boio';
export type ListingSourceName = 'manual' | 'facebook' | FetchedSourceName;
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

export type Database = {
	public: {
		Tables: {
			household: {
				Row: {
					id: string;
					name: string;
					created_by: string | null;
					created_at: string;
				};
				Insert: never;
				Update: { name?: string };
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
				};
				Insert: never;
				Update: { display_name?: string | null; language?: Language };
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
					rent_min: number;
					rent_max: number;
					over_budget_pct: number;
					include_utilities: boolean;
					radius_km: number;
					rooms_min: number;
					rooms_max: number;
					reminder_hours_before: number[];
					reminder_saved_days: number;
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
				};
				Insert: ListingFields & { created_by: string };
				Update: Partial<ListingFields>;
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
				};
				Insert: {
					listing_id: string;
					source: 'manual' | 'facebook';
					url?: string | null;
					posted_at?: string | null;
				};
				Update: never;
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
			search_area: {
				Row: {
					id: string;
					household_id: string;
					name: string;
					center_lat: number;
					center_lng: number;
					qasa_area: string | null;
					landlords: string[];
					created_at: string;
				};
				Insert: {
					name: string;
					center_lat: number;
					center_lng: number;
					qasa_area?: string | null;
					landlords?: string[];
				};
				Update: {
					name?: string;
					center_lat?: number;
					center_lng?: number;
					qasa_area?: string | null;
					landlords?: string[];
				};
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
				};
				Insert: {
					source: string;
					started_at?: string;
					finished_at?: string | null;
					found?: number | null;
					new?: number | null;
					errors?: string | null;
				};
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
					changed_by: string | null;
					changed_at: string;
				};
				Insert: { listing_id: string; status: ListingStatusName; viewing_at?: string | null };
				Update: never;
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
				};
				Insert: { listing_id: string; body: string };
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
		};
		Views: { [_ in never]: never };
		Functions: {
			create_household: {
				Args: { p_name: string };
				Returns: string;
			};
			invite_household_member: {
				Args: { p_email: string };
				Returns: 'invited' | 'joined';
			};
			ingest_listings: {
				Args: { p_source: FetchedSourceName; p_listings: Json; p_household?: string };
				Returns: { found: number; new: number };
			};
			save_push_subscription: {
				Args: { p_endpoint: string; p_p256dh: string; p_auth: string };
				Returns: undefined;
			};
			pending_alerts: {
				Args: never;
				Returns: PendingAlertRecipient[];
			};
		};
		Enums: { [_ in never]: never };
		CompositeTypes: { [_ in never]: never };
	};
};

export type Profile = Database['public']['Tables']['profile']['Row'];
export type Household = Database['public']['Tables']['household']['Row'];
export type UserPreferences = Database['public']['Tables']['user_preferences']['Row'];
export type HouseholdInvitation = Database['public']['Tables']['household_invitation']['Row'];
export type Listing = Database['public']['Tables']['listing']['Row'];
export type ListingSource = Database['public']['Tables']['listing_source']['Row'];
export type ListingImage = Database['public']['Tables']['listing_image']['Row'];
export type ListingStatus = Database['public']['Tables']['listing_status']['Row'];
export type ListingNote = Database['public']['Tables']['listing_note']['Row'];
export type PushSubscriptionRow = Database['public']['Tables']['push_subscription']['Row'];
export type Alert = Database['public']['Tables']['alert']['Row'];
export type SearchAreaRow = Database['public']['Tables']['search_area']['Row'];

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
		| 'first_seen_at'
	> & { sources: Pick<ListingSource, 'posted_at'>[] })[];
};
