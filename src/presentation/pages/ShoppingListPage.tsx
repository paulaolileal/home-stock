import { useMemo } from "react";
import { CheckCheck, PartyPopper } from "lucide-react";
import { toast } from "sonner";
import { ShoppingRow } from "@/presentation/components/ShoppingRow";
import { CollapsibleSection } from "@/presentation/components/CollapsibleSection";
import { needsShopping, useCategories, useProducts, useUpdateProducts } from "@/hooks/queries";
import { useShoppingListStore } from "@/store/shoppingListStore";
import { groupByCategory } from "@/lib/productGrouping";
import type { Product } from "@/domain/types";

export function ShoppingListPage() {
  const { data: products = [] } = useProducts();
  const { data: categories = [] } = useCategories();
  const updateProducts = useUpdateProducts();
  const targetQuantities = useShoppingListStore((s) => s.targetQuantities);
  const clearTarget = useShoppingListStore((s) => s.clearTarget);

  const list = useMemo(
    () => products.filter((p) => needsShopping(p) || p.wanted || p.inCart),
    [products],
  );
  const remaining = list.filter((p) => !p.inCart);
  const inCart = list.filter((p) => p.inCart);
  const total = list.length;
  const progress = total === 0 ? 0 : Math.round((inCart.length / total) * 100);
  const done = total > 0 && remaining.length === 0;

  const remainingGroups = useMemo(
    () => groupByCategory(remaining, categories),
    [remaining, categories],
  );
  const inCartGroups = useMemo(() => groupByCategory(inCart, categories), [inCart, categories]);

  const completeAll = () => {
    const targetFor = (p: Product) => {
      const missing = Math.max(0, p.idealQuantity - p.quantity);
      return targetQuantities[p.id] ?? missing;
    };
    const patches = remaining.map((p) => ({
      id: p.id,
      patch: { inCart: true, quantity: p.quantity + targetFor(p), wanted: false },
    }));
    updateProducts.mutate(patches, {
      onSuccess: () => {
        remaining.forEach((p) => clearTarget(p.id));
        toast.success("Todos os itens foram para o carrinho");
      },
    });
  };

  return (
    <>
      <header className="px-6 pt-12 pb-6">
        <div className="mb-5 flex items-center justify-between">
          <h1 className="animate-slide-up text-3xl font-extrabold tracking-tight">Compras</h1>
          <span className="rounded-full bg-accent/10 px-3 py-1 font-mono text-xs font-bold text-accent">
            {inCart.length} de {total}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
          <div
            className="h-full rounded-full bg-accent transition-all duration-700 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {done ? "Tudo no carrinho 🎉" : `${remaining.length} restantes • ${progress}% concluído`}
        </p>
      </header>

      <div className="space-y-6 px-6">
        {total === 0 ? (
          <Empty />
        ) : (
          <>
            {remaining.length > 0 && (
              <section>
                <h2 className="mb-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  Para comprar
                </h2>
                <div className="space-y-4 animate-slide-up">
                  {remainingGroups.map((group) => (
                    <CollapsibleSection
                      key={group.key}
                      sectionKey={`shopping:remaining:${group.key}`}
                      title={group.label}
                      count={group.products.length}
                    >
                      <div className="space-y-2 lg:space-y-3">
                        {group.products.map((p) => (
                          <ShoppingRow key={p.id} product={p} />
                        ))}
                      </div>
                    </CollapsibleSection>
                  ))}
                </div>
              </section>
            )}

            {done && (
              <div className="lg:mx-auto lg:max-w-md">
                <DoneCard />
              </div>
            )}

            {(inCart.length > 0 || remaining.length > 0) && (
              <section>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h2 className="text-xs font-bold uppercase tracking-widest text-muted-foreground">
                    No carrinho ({inCart.length})
                  </h2>
                  {remaining.length > 0 && (
                    <button
                      type="button"
                      onClick={completeAll}
                      disabled={updateProducts.isPending}
                      className="flex shrink-0 items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 disabled:opacity-50"
                    >
                      <CheckCheck className="size-3.5" strokeWidth={2.5} />
                      Concluir todos
                    </button>
                  )}
                </div>
                <div className="space-y-4">
                  {inCartGroups.map((group) => (
                    <CollapsibleSection
                      key={group.key}
                      sectionKey={`shopping:cart:${group.key}`}
                      title={group.label}
                      count={group.products.length}
                    >
                      <div className="space-y-2 lg:space-y-3">
                        {group.products.map((p) => (
                          <ShoppingRow key={p.id} product={p} />
                        ))}
                      </div>
                    </CollapsibleSection>
                  ))}
                </div>
              </section>
            )}

            <p className="pt-2 text-center text-[11px] text-muted-foreground">
              Dica: arraste um item para o lado para adicionar ao carrinho.
            </p>
          </>
        )}
      </div>
    </>
  );
}

function Empty() {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card/50 p-10 text-center">
      <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent/10 text-accent">
        <PartyPopper className="size-6" strokeWidth={2} />
      </div>
      <p className="mt-4 text-sm font-semibold text-foreground">Nada faltando</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Sua despensa está em dia. A lista aparece quando um item fica abaixo do mínimo ou é
        adicionado manualmente pelo produto.
      </p>
    </div>
  );
}

function DoneCard() {
  return (
    <div className="animate-pop-in rounded-3xl bg-accent p-6 text-center text-accent-foreground shadow-[var(--shadow-pop)]">
      <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-foreground/15">
        <PartyPopper className="size-6" strokeWidth={2.4} />
      </div>
      <p className="mt-3 text-lg font-extrabold tracking-tight">Compra concluída</p>
      <p className="mt-1 text-sm opacity-90">Bom trabalho. Quando quiser, atualize o inventário.</p>
    </div>
  );
}
