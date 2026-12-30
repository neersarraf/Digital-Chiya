import { useMemo, useState } from 'react';
import { Minus, Plus, X, Check } from 'lucide-react';
import type { CartItem, Language, Product, ProductCustomization } from '../types';
import { calculateUnitPriceNpr, formatNpr } from '../utils/pricing';
import { SafeImage } from './SafeImage';

interface ProductCustomizeModalProps {
  product: Product;
  customizations: ProductCustomization[];
  lang: Language;
  initialItem?: CartItem | null;
  onClose: () => void;
  onConfirm: (item: CartItem) => void;
}

const GROUP_META: Array<{ key: string; labelEn: string; labelNe: string; multi?: boolean }> = [
  { key: 'sugar', labelEn: 'Sugar Level', labelNe: 'चिनीको मात्रा' },
  { key: 'milk', labelEn: 'Milk Preference', labelNe: 'दूधको मात्रा' },
  { key: 'strength', labelEn: 'Tea Strength', labelNe: 'चियाको कडापन' },
  { key: 'ginger', labelEn: 'Fresh Ginger', labelNe: 'ताजा अदुवा' },
  { key: 'topping', labelEn: 'Extras & Toppings (Optional)', labelNe: 'थप स्वाद (ऐच्छिक)', multi: true },
];

export function ProductCustomizeModal({
  product,
  customizations,
  lang,
  initialItem,
  onClose,
  onConfirm,
}: ProductCustomizeModalProps) {
  const defaultVariant =
    product.variants.find((v) => v.id === initialItem?.variantId) ||
    product.variants.find((v) => v.isDefault) ||
    product.variants[0] ||
    null;

  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(defaultVariant?.id ?? null);
  const [quantity, setQuantity] = useState<number>(initialItem?.quantity ?? 1);

  const grouped = useMemo(() => {
    const map = new Map<string, ProductCustomization[]>();
    for (const c of customizations) {
      if (c.productId && c.productId !== product.id) continue;
      const list = map.get(c.groupName) ?? [];
      list.push(c);
      map.set(c.groupName, list);
    }
    return map;
  }, [customizations, product.id]);

  // Initialize selected single-choice groups + multi toppings
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, number[]>>(() => {
    const init: Record<string, number[]> = {};
    if (initialItem && initialItem.customizationIds.length > 0) {
      for (const cid of initialItem.customizationIds) {
        const found = customizations.find((c) => c.id === cid);
        if (found) {
          init[found.groupName] = [...(init[found.groupName] ?? []), found.id];
        }
      }
      return init;
    }
    if (product.isCustomizable) {
      for (const meta of GROUP_META) {
        if (meta.multi) {
          init[meta.key] = [];
        } else {
          const opts = grouped.get(meta.key) ?? [];
          const def = opts.find((o) => o.isDefault) || opts[0];
          if (def) init[meta.key] = [def.id];
        }
      }
    }
    return init;
  });

  const selectedVariant = product.variants.find((v) => v.id === selectedVariantId) ?? null;

  const selectedCustomObjects = useMemo(() => {
    if (!product.isCustomizable) return [];
    const ids = Object.values(selectedByGroup).flat();
    return customizations.filter((c) => ids.includes(c.id));
  }, [selectedByGroup, customizations, product.isCustomizable]);

  const unitPriceNpr = calculateUnitPriceNpr(
    product.basePriceNpr,
    selectedVariant?.priceDeltaNpr ?? 0,
    selectedCustomObjects.map((c) => ({
      groupName: c.groupName,
      optionLabel: c.optionLabel,
      priceDeltaNpr: c.priceDeltaNpr,
    })),
  );

  const handleSelectOption = (groupKey: string, optionId: number, multi?: boolean) => {
    setSelectedByGroup((prev) => {
      const current = prev[groupKey] ?? [];
      if (multi) {
        const exists = current.includes(optionId);
        return {
          ...prev,
          [groupKey]: exists ? current.filter((id) => id !== optionId) : [...current, optionId],
        };
      }
      return { ...prev, [groupKey]: [optionId] };
    });
  };

  const handleAdd = () => {
    const customizationIds = selectedCustomObjects.map((c) => c.id).sort((a, b) => a - b);
    const groupDisplay: Record<string, string> = {
      sugar: 'Sugar',
      milk: 'Milk',
      strength: 'Tea',
      ginger: 'Ginger',
      topping: 'Extra',
    };
    const summary = selectedCustomObjects
      .map((c) => {
        const label = lang === 'ne' && c.optionLabelNe ? c.optionLabelNe : c.optionLabel;
        if (lang === 'en' && (label === 'Normal' || label === 'Light' || label === 'Strong')) {
          return `${label} ${groupDisplay[c.groupName] || ''}`.trim();
        }
        return label;
      })
      .join(', ');
    const cartKey = initialItem?.cartKey || `${product.id}-${selectedVariant?.id ?? 0}-${customizationIds.join('_')}`;

    onConfirm({
      cartKey,
      productId: product.id,
      productName: lang === 'ne' && product.nameNe ? product.nameNe : product.name,
      productImage: product.imageUrl,
      variantId: selectedVariant?.id ?? null,
      variantLabel: selectedVariant?.label ?? 'Regular',
      customizationIds,
      customizationsSummary: summary,
      unitPriceNpr,
      quantity,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="customize-modal-title"
    >
      <div className="bg-[#FAF8F4] border border-[#E2D8C7] rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header with Product Photo */}
        <div className="flex items-start gap-4 p-5 border-b border-[#E6DEC8] bg-white">
          <SafeImage
            src={product.imageUrl}
            alt={product.name}
            className="w-24 h-20 object-cover rounded-lg shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-[#6B584B]">
              {lang === 'ne' ? product.categoryNameNe : product.categoryName}
            </p>
            <h2 id="customize-modal-title" className="text-xl font-semibold text-[#231710] leading-snug mt-0.5">
              {lang === 'ne' && product.nameNe ? product.nameNe : product.name}
            </h2>
            <p className="text-sm text-[#6B584B] mt-1 line-clamp-2">
              {lang === 'ne' && product.descriptionNe ? product.descriptionNe : product.description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customization modal"
            className="p-2 text-[#6B584B] hover:text-[#231710] rounded-lg hover:bg-[#F2EDE4] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Cup Size / Variants */}
          {product.variants.length > 0 && (
            <div>
              <h3 className="font-sans text-sm font-semibold text-[#231710] mb-2.5">
                {lang === 'ne' ? 'कपको साइज छान्नुहोस्' : 'Cup Size'}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {product.variants.map((v) => {
                  const active = selectedVariantId === v.id;
                  const variantPrice = product.basePriceNpr + v.priceDeltaNpr;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      disabled={!v.isAvailable}
                      onClick={() => setSelectedVariantId(v.id)}
                      className={`px-3.5 py-2.5 rounded-lg border text-left transition-all ${
                        active
                          ? 'border-[#2D5A3D] bg-[#2D5A3D]/8 text-[#231710]'
                          : 'border-[#E2D8C7] bg-white text-[#4A3B31] hover:border-[#B8A68E]'
                      } disabled:opacity-40`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{v.label}</span>
                        {active && <Check className="w-4 h-4 text-[#2D5A3D] shrink-0" />}
                      </div>
                      <p className="text-xs font-mono tabular-nums text-[#6B584B] mt-0.5">
                        {formatNpr(variantPrice)}
                        {v.sizeMl >= 50 ? ` · ${v.sizeMl}ml` : ''}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tea Customizations */}
          {product.isCustomizable &&
            GROUP_META.map((meta) => {
              const options = grouped.get(meta.key) ?? [];
              if (options.length === 0) return null;
              const selectedIds = selectedByGroup[meta.key] ?? [];
              return (
                <div key={meta.key}>
                  <h3 className="font-sans text-sm font-semibold text-[#231710] mb-2.5">
                    {lang === 'ne' ? meta.labelNe : meta.labelEn}
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {options.map((opt) => {
                      const active = selectedIds.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectOption(meta.key, opt.id, meta.multi)}
                          className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                            active
                              ? 'border-[#2D5A3D] bg-[#2D5A3D] text-white'
                              : 'border-[#E2D8C7] bg-white text-[#3B2314] hover:border-[#B8A68E]'
                          }`}
                        >
                          <div className="text-xs font-medium leading-tight">
                            {lang === 'ne' && opt.optionLabelNe ? opt.optionLabelNe : opt.optionLabel}
                          </div>
                          {opt.priceDeltaNpr > 0 && (
                            <div
                              className={`text-[11px] font-mono tabular-nums mt-0.5 ${
                                active ? 'text-white/85' : 'text-[#6B584B]'
                              }`}
                            >
                              +{formatNpr(opt.priceDeltaNpr)}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
        </div>

        {/* Footer with Quantity & Live NPR Total */}
        <div className="p-5 border-t border-[#E6DEC8] bg-white flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-[#6B584B]">Qty</span>
            <div className="flex items-center border border-[#D8CCB8] rounded-lg bg-[#FAF8F4]">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="p-2.5 text-[#3B2314] hover:bg-[#EFE8DC] rounded-l-lg"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="w-9 text-center text-sm font-mono tabular-nums font-semibold text-[#231710]">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(30, q + 1))}
                className="p-2.5 text-[#3B2314] hover:bg-[#EFE8DC] rounded-r-lg"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleAdd}
            className="flex-1 sm:flex-initial px-6 py-3 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-3 whitespace-nowrap"
          >
            <span>{initialItem ? 'Update Item' : 'Add to Bag'}</span>
            <span className="font-mono tabular-nums border-l border-white/25 pl-3">
              {formatNpr(unitPriceNpr * quantity)}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
