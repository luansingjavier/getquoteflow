
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "activities": {
                  Row: {
                    "actor": Database["public"]['Enums']["event_actor"],"actor_user_id": string | null,"created_at": string,"entity_id": string | null,"entity_type": string,"id": string,"organization_id": string,"summary": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor": Database["public"]['Enums']["event_actor"],"actor_user_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type": string,"id"?: string,"organization_id": string,"summary": string,"type": string
                  }
                  Update: {
                    "actor"?: Database["public"]['Enums']["event_actor"],"actor_user_id"?: string | null,"created_at"?: string,"entity_id"?: string | null,"entity_type"?: string,"id"?: string,"organization_id"?: string,"summary"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "activities_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"billing_events": {
                  Row: {
                    "event_type": string,"id": string,"occurred_at": string | null,"payload": NonNullable<Json>,"provider": string,"received_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "event_type": string,"id": string,"occurred_at"?: string | null,"payload": NonNullable<Json>,"provider"?: string,"received_at"?: string
                  }
                  Update: {
                    "event_type"?: string,"id"?: string,"occurred_at"?: string | null,"payload"?: NonNullable<Json>,"provider"?: string,"received_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"customers": {
                  Row: {
                    "address_line1": string,"address_line2": string,"archived_at": string | null,"city": string,"company": string,"country": string,"created_at": string,"created_by": string | null,"email": string,"id": string,"name": string,"notes": string,"organization_id": string,"phone": string,"postal_code": string,"region": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string,"address_line2"?: string,"archived_at"?: string | null,"city"?: string,"company"?: string,"country"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string,"id"?: string,"name": string,"notes"?: string,"organization_id": string,"phone"?: string,"postal_code"?: string,"region"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string,"address_line2"?: string,"archived_at"?: string | null,"city"?: string,"company"?: string,"country"?: string,"created_at"?: string,"created_by"?: string | null,"email"?: string,"id"?: string,"name"?: string,"notes"?: string,"organization_id"?: string,"phone"?: string,"postal_code"?: string,"region"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"follow_ups": {
                  Row: {
                    "attempts": number,"created_at": string,"id": string,"idempotency_key": string,"kind": Database["public"]['Enums']["follow_up_kind"],"last_error": string | null,"locked_at": string | null,"max_attempts": number,"organization_id": string,"provider_message_id": string | null,"quotation_id": string,"scheduled_for": string,"sent_at": string | null,"status": Database["public"]['Enums']["follow_up_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"idempotency_key": string,"kind": Database["public"]['Enums']["follow_up_kind"],"last_error"?: string | null,"locked_at"?: string | null,"max_attempts"?: number,"organization_id": string,"provider_message_id"?: string | null,"quotation_id": string,"scheduled_for": string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["follow_up_status"],"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"created_at"?: string,"id"?: string,"idempotency_key"?: string,"kind"?: Database["public"]['Enums']["follow_up_kind"],"last_error"?: string | null,"locked_at"?: string | null,"max_attempts"?: number,"organization_id"?: string,"provider_message_id"?: string | null,"quotation_id"?: string,"scheduled_for"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["follow_up_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "follow_ups_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_ups_quotation_id_organization_id_fkey"
      columns: ["quotation_id","organization_id"]
isOneToOne: false
      referencedRelation: "quotations"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"memberships": {
                  Row: {
                    "created_at": string,"id": string,"organization_id": string,"role": Database["public"]['Enums']["membership_role"],"status": Database["public"]['Enums']["membership_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"organization_id": string,"role"?: Database["public"]['Enums']["membership_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"organization_id"?: string,"role"?: Database["public"]['Enums']["membership_role"],"status"?: Database["public"]['Enums']["membership_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "memberships_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "address_line1": string,"address_line2": string,"city": string,"country": string,"created_at": string,"created_by": string | null,"currency": string,"default_tax_rate": number,"default_terms": string,"default_validity_days": number,"email": string,"id": string,"logo_path": string | null,"name": string,"next_quote_number": number,"phone": string,"postal_code": string,"quote_prefix": string,"region": string,"reminder_days": (number)[],"reminders_enabled": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string,"address_line2"?: string,"city"?: string,"country"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"default_tax_rate"?: number,"default_terms"?: string,"default_validity_days"?: number,"email"?: string,"id"?: string,"logo_path"?: string | null,"name": string,"next_quote_number"?: number,"phone"?: string,"postal_code"?: string,"quote_prefix"?: string,"region"?: string,"reminder_days"?: (number)[],"reminders_enabled"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "address_line1"?: string,"address_line2"?: string,"city"?: string,"country"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"default_tax_rate"?: number,"default_terms"?: string,"default_validity_days"?: number,"email"?: string,"id"?: string,"logo_path"?: string | null,"name"?: string,"next_quote_number"?: number,"phone"?: string,"postal_code"?: string,"quote_prefix"?: string,"region"?: string,"reminder_days"?: (number)[],"reminders_enabled"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string,"id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string,"id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string,"id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"quotation_items": {
                  Row: {
                    "created_at": string,"description": string,"discount_percent": number,"id": string,"line_discount": number,"line_subtotal": number,"line_total": number,"organization_id": string,"position": number,"quantity": number,"quotation_id": string,"tax_rate": number,"unit": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"description": string,"discount_percent"?: number,"id"?: string,"line_discount"?: number,"line_subtotal"?: number,"line_total"?: number,"organization_id": string,"position"?: number,"quantity"?: number,"quotation_id": string,"tax_rate"?: number,"unit"?: string,"unit_price"?: number
                  }
                  Update: {
                    "created_at"?: string,"description"?: string,"discount_percent"?: number,"id"?: string,"line_discount"?: number,"line_subtotal"?: number,"line_total"?: number,"organization_id"?: string,"position"?: number,"quantity"?: number,"quotation_id"?: string,"tax_rate"?: number,"unit"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotation_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotation_items_quotation_id_organization_id_fkey"
      columns: ["quotation_id","organization_id"]
isOneToOne: false
      referencedRelation: "quotations"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"quotations": {
                  Row: {
                    "created_at": string,"created_by": string | null,"currency": string,"customer_id": string,"discount_total": number,"discount_type": Database["public"]['Enums']["discount_type"],"discount_value": number,"expiry_date": string | null,"id": string,"internal_notes": string,"issue_date": string,"notes": string,"number": string,"organization_id": string,"public_token_hash": string | null,"responded_at": string | null,"response_name": string | null,"response_note": string | null,"sent_at": string | null,"status": Database["public"]['Enums']["quote_status"],"subtotal": number,"tax_total": number,"terms": string,"title": string,"total": number,"updated_at": string,"viewed_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id": string,"discount_total"?: number,"discount_type"?: Database["public"]['Enums']["discount_type"],"discount_value"?: number,"expiry_date"?: string | null,"id"?: string,"internal_notes"?: string,"issue_date"?: string,"notes"?: string,"number"?: string,"organization_id": string,"public_token_hash"?: string | null,"responded_at"?: string | null,"response_name"?: string | null,"response_note"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["quote_status"],"subtotal"?: number,"tax_total"?: number,"terms"?: string,"title"?: string,"total"?: number,"updated_at"?: string,"viewed_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"currency"?: string,"customer_id"?: string,"discount_total"?: number,"discount_type"?: Database["public"]['Enums']["discount_type"],"discount_value"?: number,"expiry_date"?: string | null,"id"?: string,"internal_notes"?: string,"issue_date"?: string,"notes"?: string,"number"?: string,"organization_id"?: string,"public_token_hash"?: string | null,"responded_at"?: string | null,"response_name"?: string | null,"response_note"?: string | null,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["quote_status"],"subtotal"?: number,"tax_total"?: number,"terms"?: string,"title"?: string,"total"?: number,"updated_at"?: string,"viewed_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotations_customer_id_organization_id_fkey"
      columns: ["customer_id","organization_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["id","organization_id"]
    },{
      foreignKeyName: "quotations_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_events": {
                  Row: {
                    "actor": Database["public"]['Enums']["event_actor"],"actor_user_id": string | null,"created_at": string,"id": string,"metadata": NonNullable<Json>,"organization_id": string,"quotation_id": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor": Database["public"]['Enums']["event_actor"],"actor_user_id"?: string | null,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"organization_id": string,"quotation_id": string,"type": string
                  }
                  Update: {
                    "actor"?: Database["public"]['Enums']["event_actor"],"actor_user_id"?: string | null,"created_at"?: string,"id"?: string,"metadata"?: NonNullable<Json>,"organization_id"?: string,"quotation_id"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_events_quotation_id_organization_id_fkey"
      columns: ["quotation_id","organization_id"]
isOneToOne: false
      referencedRelation: "quotations"
      referencedColumns: ["id","organization_id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "count": number,"key": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "count"?: number,"key": string,"window_start": string
                  }
                  Update: {
                    "count"?: number,"key"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"subscriptions": {
                  Row: {
                    "cancel_at_period_end": boolean,"created_at": string,"current_period_end": string | null,"id": string,"last_event_at": string | null,"organization_id": string,"plan": string,"provider": string,"provider_customer_id": string | null,"provider_subscription_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancel_at_period_end"?: boolean,"created_at"?: string,"current_period_end"?: string | null,"id"?: string,"last_event_at"?: string | null,"organization_id": string,"plan": string,"provider"?: string,"provider_customer_id"?: string | null,"provider_subscription_id"?: string | null,"status": string,"updated_at"?: string
                  }
                  Update: {
                    "cancel_at_period_end"?: boolean,"created_at"?: string,"current_period_end"?: string | null,"id"?: string,"last_event_at"?: string | null,"organization_id"?: string,"plan"?: string,"provider"?: string,"provider_customer_id"?: string | null,"provider_subscription_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "subscriptions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "add_member_by_email":
{ Args: { "p_email": string,"p_org": string,"p_role"?: Database["public"]['Enums']["membership_role"] }; Returns: string
                           },
"apply_subscription_event":
{ Args: { "p_cancel_at_period_end"?: boolean,"p_current_period_end"?: string,"p_event_id": string,"p_event_type": string,"p_occurred_at": string,"p_org"?: string,"p_payload": Json,"p_plan"?: string,"p_provider_customer_id"?: string,"p_provider_subscription_id"?: string,"p_status"?: string }; Returns: boolean
                           },
"check_rate_limit":
{ Args: { "p_key": string,"p_limit": number,"p_window_seconds": number }; Returns: boolean
                           },
"claim_follow_ups":
{ Args: { "p_limit"?: number,"p_only_id"?: string }; Returns: {
              "attempts": number,
"created_at": string,
"id": string,
"idempotency_key": string,
"kind": Database["public"]['Enums']["follow_up_kind"],
"last_error": string | null,
"locked_at": string | null,
"max_attempts": number,
"organization_id": string,
"provider_message_id": string | null,
"quotation_id": string,
"scheduled_for": string,
"sent_at": string | null,
"status": Database["public"]['Enums']["follow_up_status"],
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "follow_ups"
        isOneToOne: false
        isSetofReturn: true
      } },
"complete_follow_up":
{ Args: { "p_error"?: string,"p_id": string,"p_message_id"?: string,"p_success": boolean }; Returns: Database["public"]['Enums']["follow_up_status"]
                           },
"create_organization":
{ Args: { "p_address_line1"?: string,"p_address_line2"?: string,"p_city"?: string,"p_country"?: string,"p_currency"?: string,"p_default_tax_rate"?: number,"p_email"?: string,"p_name": string,"p_phone"?: string,"p_postal_code"?: string,"p_region"?: string }; Returns: string
                           },
"current_actor":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["event_actor"]
                           },
"dashboard_metrics":
{ Args: { "p_organization_id": string,"p_since"?: string }; Returns: Json
                           },
"expire_overdue_quotes":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"is_org_admin":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_org_member":
{ Args: { "p_org": string }; Returns: boolean
                           },
"is_org_owner":
{ Args: { "p_org": string }; Returns: boolean
                           },
"logo_path_org":
{ Args: { "p_name": string }; Returns: string
                           },
"org_effective_plan":
{ Args: { "p_org": string }; Returns: string
                           },
"plan_allows_reminders":
{ Args: { "p_plan": string }; Returns: boolean
                           },
"plan_max_quotes_per_month":
{ Args: { "p_plan": string }; Returns: number
                           },
"plan_max_users":
{ Args: { "p_plan": string }; Returns: number
                           },
"prune_rate_limits":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"record_quote_view":
{ Args: { "p_token_hash": string }; Returns: undefined
                           },
"respond_to_quote":
{ Args: { "p_action": string,"p_name": string,"p_note"?: string,"p_token_hash": string }; Returns: string
                           },
"save_quotation":
{ Args: { "p_items": Json,"p_organization_id": string,"p_quotation_id": string,"p_quote": Json }; Returns: string
                           },
"send_quotation":
{ Args: { "p_quotation_id": string,"p_send_email"?: boolean,"p_token_hash": string }; Returns: string
                           },
"shares_org_with":
{ Args: { "p_user": string }; Returns: boolean
                           },
"valid_reminder_days":
{ Args: { "days": (number)[] }; Returns: boolean
                           }
          }
          Enums: {
            "discount_type": "none"|"percent"|"fixed","event_actor": "user"|"customer"|"system","follow_up_kind": "delivery"|"reminder","follow_up_status": "pending"|"processing"|"sent"|"failed"|"cancelled","membership_role": "owner"|"admin"|"member","membership_status": "active"|"removed","quote_status": "draft"|"sent"|"viewed"|"accepted"|"rejected"|"expired"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "discount_type": ["none", "percent", "fixed"],"event_actor": ["user", "customer", "system"],"follow_up_kind": ["delivery", "reminder"],"follow_up_status": ["pending", "processing", "sent", "failed", "cancelled"],"membership_role": ["owner", "admin", "member"],"membership_status": ["active", "removed"],"quote_status": ["draft", "sent", "viewed", "accepted", "rejected", "expired"]
          }
        }
} as const
