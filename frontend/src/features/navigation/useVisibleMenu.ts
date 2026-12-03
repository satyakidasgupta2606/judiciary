import { useMe } from "@/features/users/hooks";
import { MENU, type MenuLink } from "./menu";

/** The menu items this user may see (admin-only ones are hidden from others). */
export function useVisibleMenu() {
  const isAdmin = useMe().data?.is_admin ?? false;
  const canSee = (item: MenuLink) => !item.isAdminOnly || isAdmin;
  return MENU.map((entry) => ("items" in entry ? { ...entry, items: entry.items.filter(canSee) } : entry));
}
