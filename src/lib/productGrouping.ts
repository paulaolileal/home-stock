import type { Category, Product } from "@/domain/types";
import { resolveName } from "@/domain/lookup";
import { compareNames } from "@/lib/utils";

export interface ProductGroup {
  /** Group identity — the raw categoryId (possibly dangling/deleted). */
  key: string;
  /** Resolved category display name, falls back to "—" for a deleted category. */
  label: string;
  products: Product[];
}

/**
 * Groups products by category for section-based lists (inventory, shopping list).
 * Groups are sorted alphabetically by category name; products within each group
 * are sorted alphabetically by name — both pt-BR locale-aware.
 */
export function groupByCategory(products: Product[], categories: Category[]): ProductGroup[] {
  const groups = new Map<string, Product[]>();
  for (const p of products) {
    const list = groups.get(p.categoryId);
    if (list) list.push(p);
    else groups.set(p.categoryId, [p]);
  }
  return Array.from(groups.entries())
    .map(([categoryId, items]) => ({
      key: categoryId,
      label: resolveName(categories, categoryId),
      products: [...items].sort((a, b) => compareNames(a.name, b.name)),
    }))
    .sort((a, b) => compareNames(a.label, b.label));
}
