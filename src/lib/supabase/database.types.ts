// Types for the tables and functions in supabase/migrations.
// Written by hand in the shape `supabase gen types typescript` produces;
// regenerate with `npx supabase gen types typescript --local` once a local
// stack is running, and keep the file in step with new migrations.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Language = 'sv' | 'en';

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
		};
		Enums: { [_ in never]: never };
		CompositeTypes: { [_ in never]: never };
	};
};

export type Profile = Database['public']['Tables']['profile']['Row'];
export type Household = Database['public']['Tables']['household']['Row'];
export type UserPreferences = Database['public']['Tables']['user_preferences']['Row'];
export type HouseholdInvitation = Database['public']['Tables']['household_invitation']['Row'];
