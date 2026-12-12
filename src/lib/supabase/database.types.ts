/**
 * Single source of truth for database types.
 *
 * These are regenerated automatically whenever the schema changes, so the
 * Studio derives them rather than keeping a second hand-maintained copy
 * that silently drifts out of date after a migration.
 */
import type { Database as GeneratedDatabase } from "@/integrations/supabase/types";

// PostgreSQL accepts NULL here to preserve the previously selected color.
// Generated RPC argument types do not express parameter nullability.
type PalSave = GeneratedDatabase["public"]["Functions"]["save_studio_business_pal_v2"];
export type Database = Omit<GeneratedDatabase, "public"> & {
  public: Omit<GeneratedDatabase["public"], "Functions"> & {
    Functions: Omit<GeneratedDatabase["public"]["Functions"], "save_studio_business_pal_v2"> & {
      save_studio_business_pal_v2: Omit<PalSave, "Args"> & {
        Args: Omit<PalSave["Args"], "main_color"> & { main_color: string | null };
      };
    };
  };
};

export type {
  Json,
  Tables,
  TablesInsert,
  TablesUpdate,
  Enums,
} from "@/integrations/supabase/types";
