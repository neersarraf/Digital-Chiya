import { useEffect, useMemo, useState } from 'react';
import { Heart, Search, SlidersHorizontal, Star } from 'lucide-react';
import type { Language, Product, StorefrontData } from '../types';
import { formatNpr } from '../utils/pricing';
import { t } from '../utils/i18n';
import { SafeImage } from './SafeImage';

interface MenuViewProps {
  storefront: StorefrontData;
  lang: Language;
  initialCategorySlug?: string;
  wishlistIds: number[];
  onToggleWishlist: (productId: number) => void;
  onSelectProduct: (product: Product) => void;
}

type HighlightFilter = 'all' | 'combos' | 'bestseller' | 'featured' | 'special' | 'recent' | 'favourites';

export function MenuView({
  storefront,
  lang,
  initialCategorySlug = 'all',
  wishlistIds,
  onToggleWishlist,
  onSelectProduct,
}: MenuViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>(initialCategorySlug || 'all');
  const [highlight, setHighlight] = useState<HighlightFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setSelectedCategory(initialCategorySlug || 'all');
  }, [initialCategorySlug]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = storefront.products.filter((p) => {
      if (selectedCategory !== 'all' && p.categorySlug !== selectedCategory) return false;
      if (highlight === 'combos' && !p.isCombo && p.categorySlug !== 'combos-office') return false;
      if (highlight === 'bestseller' && !p.isBestseller) return false;
      if (highlight === 'featured' && !p.isFeatured) return false;
      if (highlight === 'special' && !p.isSpecial) return false;
      if (highlight === 'favourites' && !wishlistIds.includes(p.id)) return false;
      if (q) {
        const hay = `${p.name} ${p.nameNe} ${p.description} ${p.categoryName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (highlight === 'recent') {
      list = [...list].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
      );
    }
    return list;
  }, [storefront.products, selectedCategory, highlight, searchQuery, wishlistIds]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header & Search */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#E6DEC8] pb-6">
        <div>
          <p className="text-xs text-[#6B584B]">{t('menuSubtitle', lang)}</p>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#231710] mt-1">
            {t('menuTitle', lang)}
          </h1>
          <p className="text-xs text-[#2D5A3D] mt-1.5 font-medium">{t('bulkHint', lang)}</p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-[#8B7564] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('searchPlaceholder', lang)}
            aria-label="Search menu products"
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-[#D8CCB8] bg-white text-[#231710] focus:outline-none focus:border-[#2D5A3D]"
          />
        </div>
      </div>

      {/* Category Filter Bar */}
      <div className="space-y-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-[#3B2314] text-white'
                : 'bg-white border border-[#E2D8C7] text-[#4A3B31] hover:border-[#B8A68E]'
            }`}
          >
            {t('allCategories', lang)} ({storefront.products.length})
          </button>
          {storefront.categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.slug)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat.slug
                  ? 'bg-[#3B2314] text-white'
                  : 'bg-white border border-[#E2D8C7] text-[#4A3B31] hover:border-[#B8A68E]'
              }`}
            >
              {lang === 'ne' && cat.nameNe ? cat.nameNe : cat.name}
            </button>
          ))}
        </div>

        {/* Secondary Highlight Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#EFE8DC] rounded-lg overflow-x-auto">
            {(
              [
                ['all', t('allItems', lang)],
                ['combos', t('combosAndOffice', lang)],
                ['bestseller', t('bestsellers', lang)],
                ['featured', t('featured', lang)],
                ['special', t('specials', lang)],
                ['favourites', `${t('favourites', lang)} (${wishlistIds.length})`],
              ] as Array<[HighlightFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setHighlight(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  highlight === key
                    ? 'bg-white text-[#231710] shadow-xs'
                    : 'text-[#6B584B] hover:text-[#231710]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <p className="text-xs text-[#6B584B] tabular-nums">
            Showing {filteredProducts.length} item{filteredProducts.length === 1 ? '' : 's'}
          </p>
        </div>
      </div>

      {/* Product Grid */}
      {filteredProducts.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-[#E6DEC8]">
          <SlidersHorizontal className="w-8 h-8 mx-auto text-[#A89684] mb-3" />
          <p className="font-serif text-xl text-[#231710]">No matching teas or snacks</p>
          <p className="text-sm text-[#6B584B] mt-1">
            Try clearing your search or switching to All Categories.
          </p>
          <button
            type="button"
            onClick={() => {
              setSelectedCategory('all');
              setHighlight('all');
              setSearchQuery('');
            }}
            className="mt-4 px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {filteredProducts.map((product) => {
            const liked = wishlistIds.includes(product.id);
            return (
              <article
                key={product.id}
                className={`bg-white rounded-xl border border-[#E6DEC8] overflow-hidden flex flex-col transition-all ${
                  product.isAvailable ? 'hover:-translate-y-0.5 hover:shadow-md' : 'opacity-70'
                }`}
              >
                <div className="relative aspect-[4/3] bg-[#F2EDE4] overflow-hidden">
                  <SafeImage
                    src={product.imageUrl}
                    alt={product.name}
                    className={`w-full h-full object-cover ${!product.isAvailable ? 'grayscale-[60%]' : ''}`}
                  />
                  <button
                    type="button"
                    aria-label={liked ? `Remove ${product.name} from favourites` : `Add ${product.name} to favourites`}
                    onClick={() => onToggleWishlist(product.id)}
                    className="absolute top-3 right-3 p-2 rounded-full bg-white/90 text-[#3B2314] hover:bg-white"
                  >
                    <Heart className={`w-4 h-4 ${liked ? 'fill-[#9E3A2F] text-[#9E3A2F]' : ''}`} />
                  </button>
                </div>

                <div className="p-5 flex-1 flex flex-col">
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-xs text-[#6B584B]">
                    <span>{lang === 'ne' ? product.categoryNameNe : product.categoryName}</span>
                    {product.isCombo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#2D5A3D] font-medium">Combo</span>
                      </>
                    )}
                    {product.bulkMinQty && product.bulkDiscountPercent ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#8B5A2B] font-medium">
                          {product.bulkDiscountPercent}% off {product.bulkMinQty}+
                        </span>
                      </>
                    ) : null}
                    {product.isBestseller && !product.isCombo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#2D5A3D] font-medium">Bestseller</span>
                      </>
                    )}
                    {product.isSpecial && !product.isCombo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#8B5A2B] font-medium">Special</span>
                      </>
                    )}
                    {product.avgRating !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums text-[#231710]">
                          <Star className="w-3 h-3 fill-[#C88A2E] text-[#C88A2E]" />
                          {product.avgRating} ({product.reviewCount})
                        </span>
                      </>
                    )}
                  </div>

                  <h2 className="text-lg font-semibold text-[#231710] mt-1.5 leading-snug">
                    {lang === 'ne' && product.nameNe ? product.nameNe : product.name}
                  </h2>
                  <p className="text-sm text-[#6B584B] mt-1.5 line-clamp-2 flex-1">
                    {lang === 'ne' && product.descriptionNe ? product.descriptionNe : product.description}
                  </p>

                  {product.variants.length > 0 && (
                    <p className="text-xs text-[#8B7564] mt-3">
                      Sizes: {product.variants.map((v) => v.label).join(' / ')}
                    </p>
                  )}

                  <div className="mt-4 pt-4 border-t border-[#F0E9DC] flex items-center justify-between gap-3">
                    <span className="font-mono tabular-nums text-base font-semibold text-[#231710]">
                      {formatNpr(product.basePriceNpr)}
                    </span>

                    {product.isAvailable ? (
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="px-4 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        {product.isCustomizable ? t('customizeAdd', lang) : t('quickAdd', lang)}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-[#9E3A2F]">
                        {t('outOfStock', lang)}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
