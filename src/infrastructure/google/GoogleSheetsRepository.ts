/**
 * Implementação Google Sheets do InventoryRepository.
 *
 * Estratégia:
 * - Lê todas as abas via `values.get`.
 * - Escreve por linha: localiza a linha pelo ID, faz PUT em values/{aba}!A{n}:N{n}.
 * - Cria novas linhas via `values:append` (atômico, sem risco de race condition).
 *
 * Requisições passam por `googleApiFetch` (garante um access_token fresco,
 * renovando silenciosamente em segundo plano quando necessário — o token
 * nunca é passado ao construtor, nem persistido em localStorage).
 */

import type { InventoryRepository } from "@/domain/repository";
import type { Category, Location, Product } from "@/domain/types";
import { categoryId, locationId, productId } from "@/lib/idgen";
import { googleApiFetch } from "./googleApiFetch";

const API = "https://sheets.googleapis.com/v4/spreadsheets";

const SHEETS = {
  products: "products",
  categories: "categories",
  locations: "locations",
} as const;

const PRODUCT_HEADERS = [
  "product_id",
  "name",
  "category_id",
  "location_id",
  "quantity",
  "min_quantity",
  "ideal_quantity",
  "unit",
  "notes",
  "barcode",
  "image",
  "favorite",
  "in_cart",
  "updated_at",
  "wanted",
];

export interface GoogleSheetsConfig {
  spreadsheetId: string;
}

export class GoogleSheetsRepository implements InventoryRepository {
  private productHeadersReady: Promise<void> | null = null;

  constructor(private readonly cfg: GoogleSheetsConfig) {}

  /**
   * Accounts set up before a new product column was introduced have a header
   * row that is missing it (SheetsInitializer.ensureSheets only runs once,
   * during initial setup) — reads would silently drop that column's data.
   * Patches the header row in place the first time it's out of date; cached
   * per instance so it only checks once per session.
   */
  private async ensureProductHeaders(): Promise<void> {
    if (!this.productHeadersReady) {
      this.productHeadersReady = (async () => {
        const [current] = await this.getValues(`${SHEETS.products}!1:1`);
        const trimmed = (current ?? []).map((h) => h.trim());
        const upToDate =
          trimmed.length >= PRODUCT_HEADERS.length &&
          PRODUCT_HEADERS.every((h, i) => trimmed[i] === h);
        if (upToDate) return;
        await this.request(
          `/values/${SHEETS.products}!A1:${columnLetter(PRODUCT_HEADERS.length)}1?valueInputOption=USER_ENTERED`,
          { method: "PUT", body: JSON.stringify({ values: [PRODUCT_HEADERS] }) },
        );
      })();
    }
    return this.productHeadersReady;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    return googleApiFetch<T>(`${API}/${this.cfg.spreadsheetId}${path}`, {
      ...init,
      apiLabel: "Sheets API",
    });
  }

  private async getValues(range: string): Promise<string[][]> {
    const data = await this.request<{ values?: string[][] }>(`/values/${range}`);
    return data.values ?? [];
  }

  private rowsToObjects(rows: string[][]): Record<string, string>[] {
    if (rows.length === 0) return [];
    const [headers, ...body] = rows;
    const trimmed = headers.map((h) => h.trim());
    return body.map((r) => {
      const obj: Record<string, string> = {};
      trimmed.forEach((h, i) => (obj[h] = r[i] ?? ""));
      return obj;
    });
  }

  private async findRowIndex(sheet: string, idColumn: string, id: string): Promise<number> {
    const rows = await this.getValues(sheet);
    const headers = rows[0]?.map((h) => h.trim()) ?? [];
    const headerIdx = headers.indexOf(idColumn);
    if (headerIdx < 0) throw new Error(`Cabeçalho ${idColumn} não encontrado em ${sheet}`);
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][headerIdx] === id) return i + 1; // 1-indexed
    }
    throw new Error(`${idColumn}=${id} não encontrado em ${sheet}`);
  }

  private async getSheetId(sheetName: string): Promise<number> {
    const data = await this.request<{
      sheets: { properties: { sheetId: number; title: string } }[];
    }>("");
    const sheet = data.sheets.find((s) => s.properties.title === sheetName);
    if (!sheet) throw new Error(`Aba "${sheetName}" não encontrada na planilha`);
    return sheet.properties.sheetId;
  }

  private async deleteRow(sheet: string, idColumn: string, id: string): Promise<void> {
    const rowIdx = await this.findRowIndex(sheet, idColumn, id);
    const sheetId = await this.getSheetId(sheet);
    await this.request("/:batchUpdate", {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: { sheetId, dimension: "ROWS", startIndex: rowIdx - 1, endIndex: rowIdx },
            },
          },
        ],
      }),
    });
  }

  // ---------------------------------------------------------------------
  // products
  // ---------------------------------------------------------------------

  private rowToProduct(r: Record<string, string>): Product {
    return {
      id: r.product_id,
      name: r.name,
      categoryId: r.category_id,
      locationId: r.location_id,
      quantity: Number(r.quantity) || 0,
      minQuantity: Number(r.min_quantity) || 0,
      idealQuantity: Number(r.ideal_quantity) || 0,
      unit: r.unit,
      notes: r.notes || undefined,
      barcode: r.barcode || undefined,
      image: r.image || undefined,
      favorite: parseBool(r.favorite),
      inCart: parseBool(r.in_cart),
      wanted: parseBool(r.wanted),
      updatedAt: r.updated_at,
    };
  }

  private productToRow(p: Product): (string | number)[] {
    return [
      p.id,
      p.name,
      p.categoryId,
      p.locationId,
      p.quantity,
      p.minQuantity,
      p.idealQuantity,
      p.unit,
      p.notes ?? "",
      p.barcode ?? "",
      p.image ?? "",
      String(p.favorite),
      String(!!p.inCart),
      p.updatedAt,
      String(!!p.wanted),
    ];
  }

  async getProducts(): Promise<Product[]> {
    await this.ensureProductHeaders();
    const rows = await this.getValues(SHEETS.products);
    return this.rowsToObjects(rows)
      .filter((r) => !!r.product_id)
      .map((r) => this.rowToProduct(r));
  }

  async createProduct(input: Omit<Product, "id" | "updatedAt">): Promise<Product> {
    await this.ensureProductHeaders();
    const product: Product = { ...input, id: productId(), updatedAt: new Date().toISOString() };
    await this.request(`/values/${SHEETS.products}:append?valueInputOption=USER_ENTERED`, {
      method: "POST",
      body: JSON.stringify({ values: [this.productToRow(product)] }),
    });
    return product;
  }

  async updateProduct(id: string, patch: Partial<Omit<Product, "id">>): Promise<Product> {
    const all = await this.getProducts();
    const current = all.find((p) => p.id === id);
    if (!current) throw new Error(`Produto ${id} não encontrado`);
    const updated: Product = {
      ...current,
      ...patch,
      id,
      updatedAt: new Date().toISOString(),
    };
    const rowIdx = await this.findRowIndex(SHEETS.products, "product_id", id);
    await this.request(
      `/values/${SHEETS.products}!A${rowIdx}:${columnLetter(PRODUCT_HEADERS.length)}${rowIdx}?valueInputOption=USER_ENTERED`,
      { method: "PUT", body: JSON.stringify({ values: [this.productToRow(updated)] }) },
    );
    return updated;
  }

  /**
   * Bulk variant of `updateProduct`: reads the sheet once, then writes every
   * changed row in a single `values:batchUpdate` request (e.g. "mark all as
   * purchased" in the shopping list) instead of one full read+write per product.
   */
  async updateProducts(
    patches: { id: string; patch: Partial<Omit<Product, "id">> }[],
  ): Promise<Product[]> {
    if (patches.length === 0) return [];

    await this.ensureProductHeaders();
    const rows = await this.getValues(SHEETS.products);
    const headers = rows[0]?.map((h) => h.trim()) ?? [];
    const idColIdx = headers.indexOf("product_id");
    if (idColIdx < 0) throw new Error(`Cabeçalho product_id não encontrado em ${SHEETS.products}`);

    const rowIndexById = new Map<string, number>();
    for (let i = 1; i < rows.length; i++) {
      const id = rows[i][idColIdx];
      if (id) rowIndexById.set(id, i + 1); // 1-indexed
    }
    const currentById = new Map(
      this.rowsToObjects(rows)
        .filter((r) => !!r.product_id)
        .map((r) => this.rowToProduct(r))
        .map((p) => [p.id, p] as const),
    );

    const now = new Date().toISOString();
    const updated: Product[] = [];
    const data: { range: string; values: (string | number)[][] }[] = [];
    for (const { id, patch } of patches) {
      const current = currentById.get(id);
      const rowIdx = rowIndexById.get(id);
      if (!current || !rowIdx) throw new Error(`Produto ${id} não encontrado`);
      const merged: Product = { ...current, ...patch, id, updatedAt: now };
      data.push({
        range: `${SHEETS.products}!A${rowIdx}:${columnLetter(PRODUCT_HEADERS.length)}${rowIdx}`,
        values: [this.productToRow(merged)],
      });
      updated.push(merged);
    }

    await this.request("/values:batchUpdate", {
      method: "POST",
      body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
    });

    return updated;
  }

  async deleteProduct(id: string): Promise<void> {
    await this.deleteRow(SHEETS.products, "product_id", id);
  }

  // ---------------------------------------------------------------------
  // categories
  // ---------------------------------------------------------------------

  async getCategories(): Promise<Category[]> {
    const rows = await this.getValues(SHEETS.categories);
    return this.rowsToObjects(rows)
      .filter((r) => !!r.category_id)
      .map((r) => ({ id: r.category_id, name: r.name, emoji: r.emoji || undefined }));
  }

  async createCategory(name: string, emoji?: string): Promise<Category> {
    const existing = await this.getCategories();
    const found = existing.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (found) return found;

    const category: Category = { id: categoryId(name), name, emoji };
    await this.request(`/values/${SHEETS.categories}:append?valueInputOption=USER_ENTERED`, {
      method: "POST",
      body: JSON.stringify({ values: [[category.id, category.name, category.emoji ?? ""]] }),
    });
    return category;
  }

  async updateCategory(id: string, patch: { name?: string; emoji?: string }): Promise<Category> {
    const existing = await this.getCategories();
    const current = existing.find((c) => c.id === id);
    if (!current) throw new Error(`Categoria ${id} não encontrada`);
    const name = patch.name ?? current.name;
    if (patch.name) {
      const duplicate = existing.find(
        (c) => c.id !== id && c.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) throw new Error(`Já existe uma categoria chamada "${name}"`);
    }

    const updated: Category = {
      ...current,
      name,
      emoji: patch.emoji !== undefined ? patch.emoji : current.emoji,
    };
    const rowIdx = await this.findRowIndex(SHEETS.categories, "category_id", id);
    await this.request(
      `/values/${SHEETS.categories}!A${rowIdx}:C${rowIdx}?valueInputOption=USER_ENTERED`,
      {
        method: "PUT",
        body: JSON.stringify({ values: [[updated.id, updated.name, updated.emoji ?? ""]] }),
      },
    );
    return updated;
  }

  async deleteCategory(id: string): Promise<void> {
    await this.deleteRow(SHEETS.categories, "category_id", id);
  }

  // ---------------------------------------------------------------------
  // locations
  // ---------------------------------------------------------------------

  async getLocations(): Promise<Location[]> {
    const rows = await this.getValues(SHEETS.locations);
    return this.rowsToObjects(rows)
      .filter((r) => !!r.location_id)
      .map((r) => ({ id: r.location_id, name: r.name }));
  }

  async createLocation(name: string): Promise<Location> {
    const existing = await this.getLocations();
    const found = existing.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (found) return found;

    const location: Location = { id: locationId(name), name };
    await this.request(`/values/${SHEETS.locations}:append?valueInputOption=USER_ENTERED`, {
      method: "POST",
      body: JSON.stringify({ values: [[location.id, location.name]] }),
    });
    return location;
  }

  async updateLocation(id: string, name: string): Promise<Location> {
    const existing = await this.getLocations();
    const current = existing.find((l) => l.id === id);
    if (!current) throw new Error(`Local ${id} não encontrado`);
    const duplicate = existing.find(
      (l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) throw new Error(`Já existe um local chamado "${name}"`);

    const updated: Location = { ...current, name };
    const rowIdx = await this.findRowIndex(SHEETS.locations, "location_id", id);
    await this.request(
      `/values/${SHEETS.locations}!A${rowIdx}:B${rowIdx}?valueInputOption=USER_ENTERED`,
      { method: "PUT", body: JSON.stringify({ values: [[updated.id, updated.name]] }) },
    );
    return updated;
  }

  async deleteLocation(id: string): Promise<void> {
    await this.deleteRow(SHEETS.locations, "location_id", id);
  }
}

/**
 * Sheets stores a "true"/"false" string written with USER_ENTERED as a real
 * boolean cell, and values.get returns it formatted back as "TRUE"/"FALSE"
 * (uppercase) — so the comparison must be case-insensitive.
 */
function parseBool(v: string | undefined): boolean {
  return (v ?? "").trim().toLowerCase() === "true";
}

/** Converts a 1-indexed column number to its A1 letter (1 -> A, 14 -> N, 27 -> AA). */
function columnLetter(n: number): string {
  let s = "";
  let num = n;
  while (num > 0) {
    const rem = (num - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}
