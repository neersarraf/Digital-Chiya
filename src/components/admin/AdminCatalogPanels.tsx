import { useState } from 'react';
import { Camera, Edit2, Plus, Trash2 } from 'lucide-react';
import type { DeliveryZone, Product, ProductCategory } from '../../types';
import { formatNpr } from '../../utils/pricing';
import { apiRequest } from '../../lib/api';
import {
  COMPENSATION_MODE_LABELS,
  summarizeCompensationPlan,
  type ChaiCommissionType,
  type CompensationMode,
  type PayoutCycle,
} from '../../utils/payroll';

const IMAGE_PRESETS = [
  { label: 'Masala / Milk Chiya', url: '/src/assets/images/product_matka_masala_chiya_1798616928135.jpg' },
  { label: 'Ginger / Lemon / Black Tea', url: '/src/assets/images/product_ginger_lemon_tea_1798616929630.jpg' },
  { label: 'Ilam Green Tea', url: '/src/assets/images/product_ilam_green_tea_1798616930617.jpg' },
  { label: 'Coffee & Cold Beverages', url: '/src/assets/images/product_cold_coffee_chiya_1798616932223.jpg' },
  { label: 'Bakery & Snacks', url: '/src/assets/images/product_bakery_snacks_1798616932117.jpg' },
];

export interface AdminRider {
  id: number;
  userId: number;
  fullName: string;
  phone: string;
  vehicleType: string;
  vehicleNumber: string;
  isAvailable: boolean;
  totalDeliveries: number;
  compensationMode: CompensationMode;
  monthlySalaryNpr: number;
  deliveryFeeSharePercent: number;
  perDeliveryFixedNpr: number;
  chaiCommissionType: ChaiCommissionType;
  chaiCommissionValue: number;
  payoutCycle: PayoutCycle;
}

export interface AdminCoupon {
  id: number;
  code: string;
  description: string;
  discountType: string;
  discountValue: number;
  minOrderNpr: number;
  maxDiscountNpr: number | null;
  firstOrderOnly: boolean;
  expiresAt: string | null;
  usedCount: number;
  isActive: boolean;
}

export function AdminProductsPanel({
  products,
  categories,
  onReload,
}: {
  products: Product[];
  categories: ProductCategory[];
  onReload: () => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [nameNe, setNameNe] = useState('');
  const [categoryId, setCategoryId] = useState<number>(categories[0]?.id || 1);
  const [basePriceNpr, setBasePriceNpr] = useState('70');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState(IMAGE_PRESETS[0].url);
  const [isFeatured, setIsFeatured] = useState(false);
  const [isBestseller, setIsBestseller] = useState(false);
  const [isSpecial, setIsSpecial] = useState(false);
  const [isCustomizable, setIsCustomizable] = useState(true);
  const [isCombo, setIsCombo] = useState(false);
  const [bulkMinQty, setBulkMinQty] = useState('0');
  const [bulkDiscountPercent, setBulkDiscountPercent] = useState('0');

  const [newCatName, setNewCatName] = useState('');
  const [newCatNe, setNewCatNe] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setNameNe('');
    setBasePriceNpr('70');
    setDescription('');
    setImageUrl(IMAGE_PRESETS[0].url);
    setIsFeatured(false);
    setIsBestseller(false);
    setIsSpecial(false);
    setIsCustomizable(true);
    setIsCombo(false);
    setBulkMinQty('0');
    setBulkDiscountPercent('0');
  };

  const startEdit = (p: Product) => {
    setEditingId(p.id);
    setName(p.name);
    setNameNe(p.nameNe);
    setCategoryId(p.categoryId);
    setBasePriceNpr(String(p.basePriceNpr));
    setDescription(p.description);
    setImageUrl(p.imageUrl);
    setIsFeatured(p.isFeatured);
    setIsBestseller(p.isBestseller);
    setIsSpecial(p.isSpecial);
    setIsCustomizable(p.isCustomizable);
    setIsCombo(Boolean(p.isCombo));
    setBulkMinQty(String(p.bulkMinQty || 0));
    setBulkDiscountPercent(String(p.bulkDiscountPercent || 0));
  };

  const handleProductPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
      setMsg('Please select a JPG, PNG, or WebP photo from your phone or computer.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 800;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        if (compressed.length > 580000) {
          setImageUrl(canvas.toDataURL('image/jpeg', 0.65));
        } else {
          setImageUrl(compressed);
        }
        setMsg('Photo resized & ready — click Save Product to publish it.');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const payload = {
      name,
      nameNe: nameNe || name,
      categoryId,
      basePriceNpr: Number(basePriceNpr),
      description,
      imageUrl,
      isFeatured,
      isBestseller,
      isSpecial,
      isCustomizable,
      isCombo,
      bulkMinQty: Number(bulkMinQty) || 0,
      bulkDiscountPercent: Number(bulkDiscountPercent) || 0,
    };

    try {
      if (editingId) {
        await apiRequest(`/api/admin/products/${editingId}`, {
          method: 'PATCH',
          requireToken: true,
          body: JSON.stringify(payload),
        });
        setMsg('Product updated.');
      } else {
        await apiRequest('/api/admin/products', {
          method: 'POST',
          requireToken: true,
          body: JSON.stringify(payload),
        });
        setMsg('New product added to the live menu.');
      }
      resetForm();
      await onReload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const handleToggleAvailability = async (p: Product) => {
    await apiRequest(`/api/admin/products/${p.id}`, {
      method: 'PATCH',
      requireToken: true,
      body: JSON.stringify({ isAvailable: !p.isAvailable }),
    });
    await onReload();
  };

  const handleDeleteProduct = async (id: number) => {
    await apiRequest(`/api/admin/products/${id}`, { method: 'DELETE', requireToken: true });
    await onReload();
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiRequest('/api/admin/categories', {
      method: 'POST',
      requireToken: true,
      body: JSON.stringify({ name: newCatName, nameNe: newCatNe || newCatName }),
    });
    setNewCatName('');
    setNewCatNe('');
    await onReload();
  };

  return (
    <div className="space-y-8">
      {/* Add / Edit Product Form */}
      <form onSubmit={handleSaveProduct} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-sans text-base font-semibold text-[#231710]">
            {editingId ? 'Edit Menu Item' : 'Add New Menu Product'}
          </h2>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs text-[#6B584B] underline">
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Product Name (English) *"
            className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="text"
            value={nameNe}
            onChange={(e) => setNameNe(e.target.value)}
            placeholder="Product Name (Nepali)"
            className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <select
            value={categoryId}
            onChange={(e) => setCategoryId(Number(e.target.value))}
            className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            required
            min={1}
            value={basePriceNpr}
            onChange={(e) => setBasePriceNpr(e.target.value)}
            placeholder="Base Price (NPR) *"
            className="px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Product Description *"
            className="px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <div className="flex flex-wrap items-center gap-2">
            {imageUrl && (
              <img
                src={imageUrl}
                alt="Product preview"
                className="w-10 h-10 rounded-lg object-cover border border-[#D8CCB8] shrink-0"
              />
            )}
            <label className="px-3 py-2 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0">
              <Camera className="w-3.5 h-3.5" />
              Phone Photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                capture="environment"
                onChange={handleProductPhotoUpload}
                className="hidden"
              />
            </label>
            <select
              value={IMAGE_PRESETS.some((p) => p.url === imageUrl) ? imageUrl : ''}
              onChange={(e) => {
                if (e.target.value) setImageUrl(e.target.value);
              }}
              aria-label="Choose preset tea photograph"
              className="px-2.5 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            >
              <option value="">Custom / Uploaded</option>
              {IMAGE_PRESETS.map((p) => (
                <option key={p.url} value={p.url}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={imageUrl.startsWith('data:') ? 'Uploaded phone photo (compressed)' : imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="Image URL"
              className="flex-1 min-w-[120px] px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#EFE8DC] bg-[#FAF8F4] text-[#4A3B31]">
            <input
              type="checkbox"
              checked={isCombo}
              onChange={(e) => setIsCombo(e.target.checked)}
              className="accent-[#2D5A3D]"
            />
            Mark as Combo / Office Pack
          </label>
          <input
            type="number"
            min={0}
            value={bulkMinQty}
            onChange={(e) => setBulkMinQty(e.target.value)}
            placeholder="Bulk Min Qty (0 = default 10+)"
            aria-label="Bulk minimum quantity"
            className="px-3 py-2 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] font-mono"
          />
          <input
            type="number"
            min={0}
            max={50}
            value={bulkDiscountPercent}
            onChange={(e) => setBulkDiscountPercent(e.target.value)}
            placeholder="Bulk Discount % (e.g. 10)"
            aria-label="Bulk discount percent"
            className="px-3 py-2 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] font-mono"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap gap-4 text-xs text-[#4A3B31]">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} className="accent-[#2D5A3D]" />
              Featured
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={isBestseller} onChange={(e) => setIsBestseller(e.target.checked)} className="accent-[#2D5A3D]" />
              Bestseller
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={isSpecial} onChange={(e) => setIsSpecial(e.target.checked)} className="accent-[#2D5A3D]" />
              Special
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={isCustomizable} onChange={(e) => setIsCustomizable(e.target.checked)} className="accent-[#2D5A3D]" />
              Customizable Tea Options
            </label>
          </div>
          <button
            type="submit"
            className="px-5 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            {editingId ? 'Save Product Changes' : 'Add Product'}
          </button>
        </div>
        {msg && <p className="text-xs text-[#2D5A3D]">{msg}</p>}
      </form>

      {/* Product Table */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E6DEC8] flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-sans text-sm font-semibold text-[#231710]">
            Menu Catalogue ({products.length} items)
          </h3>
          <form onSubmit={handleAddCategory} className="flex items-center gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              placeholder="New category name"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
            <input
              type="text"
              value={newCatNe}
              onChange={(e) => setNewCatNe(e.target.value)}
              placeholder="Nepali name"
              className="px-2.5 py-1.5 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] w-28"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-[#3B2314] text-white text-xs font-medium">
              Add Category
            </button>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                <th className="py-3 px-5 font-medium">Product</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium text-right">Base Price</th>
                <th className="py-3 px-4 font-medium">Availability</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4EFE6]">
              {products.map((p) => (
                <tr key={p.id} className="hover:bg-[#FAF8F4]">
                  <td className="py-3 px-5">
                    <p className="font-medium text-[#231710]">{p.name}</p>
                    <p className="text-xs text-[#8B7564]">
                      {[
                        p.isFeatured && 'Featured',
                        p.isBestseller && 'Bestseller',
                        p.isSampleData && 'Sample item',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Active item'}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-xs text-[#6B584B]">{p.categoryName}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-medium">
                    {formatNpr(p.basePriceNpr)}
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => handleToggleAvailability(p)}
                      className={`text-xs font-semibold ${p.isAvailable ? 'text-[#2D5A3D]' : 'text-[#9E3A2F]'}`}
                    >
                      {p.isAvailable ? 'Available' : 'Out of Stock'}
                    </button>
                  </td>
                  <td className="py-3 px-5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      aria-label={`Edit ${p.name}`}
                      className="p-1.5 text-[#3B2314] hover:bg-[#EFE8DC] rounded-md mr-1"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p.id)}
                      aria-label={`Delete ${p.name}`}
                      className="p-1.5 text-[#9E3A2F] hover:bg-[#FDF2F0] rounded-md"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminDeliveryPanel({
  zones,
  riders,
  onReload,
}: {
  zones: DeliveryZone[];
  riders: AdminRider[];
  onReload: () => Promise<void>;
}) {
  const [zName, setZName] = useState('');
  const [zDesc, setZDesc] = useState('');
  const [zFee, setZFee] = useState('35');
  const [zFreeMin, setZFreeMin] = useState('400');
  const zEta = '25';

  // Inline zone rate editing
  const [editingZoneId, setEditingZoneId] = useState<number | null>(null);
  const [editZoneFee, setEditZoneFee] = useState('30');
  const [editZoneFreeMin, setEditZoneFreeMin] = useState('400');
  const [editZoneEta, setEditZoneEta] = useState('25');

  // New rider registration + compensation plan
  const [rName, setRName] = useState('');
  const [rPhone, setRPhone] = useState('');
  const [rPass, setRPass] = useState('');
  const [rVehicle, setRVehicle] = useState('Scooter');
  const [rPlate, setRPlate] = useState('');
  const [rCompMode, setRCompMode] = useState<CompensationMode>('SALARY_PLUS_COMMISSION');
  const [rSalary, setRSalary] = useState('12000');
  const [rFeeShare, setRFeeShare] = useState('50');
  const [rPerOrder, setRPerOrder] = useState('10');
  const [rChaiType, setRChaiType] = useState<ChaiCommissionType>('PER_CUP');
  const [rChaiVal, setRChaiVal] = useState('2');
  const [rCycle, setRCycle] = useState<PayoutCycle>('MONTHLY');

  // Inline pay-plan edit for existing rider
  const [editingRiderId, setEditingRiderId] = useState<number | null>(null);
  const [erMode, setErMode] = useState<CompensationMode>('SALARY_PLUS_COMMISSION');
  const [erSalary, setErSalary] = useState('12000');
  const [erFeeShare, setErFeeShare] = useState('50');
  const [erPerOrder, setErPerOrder] = useState('10');
  const [erChaiType, setErChaiType] = useState<ChaiCommissionType>('PER_CUP');
  const [erChaiVal, setErChaiVal] = useState('2');
  const [erCycle, setErCycle] = useState<PayoutCycle>('MONTHLY');

  const [msg, setMsg] = useState<string | null>(null);

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    await apiRequest('/api/admin/zones', {
      method: 'POST',
      requireToken: true,
      body: JSON.stringify({
        name: zName,
        areaDescription: zDesc,
        deliveryChargeNpr: Number(zFee),
        freeDeliveryMinOrderNpr: Number(zFreeMin),
        estimatedMinutes: Number(zEta),
      }),
    });
    setZName('');
    setZDesc('');
    setMsg('Birgunj delivery zone added.');
    await onReload();
  };

  const startEditZone = (z: DeliveryZone) => {
    setEditingZoneId(z.id);
    setEditZoneFee(String(z.deliveryChargeNpr));
    setEditZoneFreeMin(String(z.freeDeliveryMinOrderNpr));
    setEditZoneEta(String(z.estimatedMinutes));
  };

  const handleSaveZoneRates = async (zoneId: number) => {
    setMsg(null);
    await apiRequest(`/api/admin/zones/${zoneId}`, {
      method: 'PATCH',
      requireToken: true,
      body: JSON.stringify({
        deliveryChargeNpr: Number(editZoneFee),
        freeDeliveryMinOrderNpr: Number(editZoneFreeMin),
        estimatedMinutes: Number(editZoneEta),
      }),
    });
    setEditingZoneId(null);
    setMsg('Zone delivery charge updated live on checkout.');
    await onReload();
  };

  const handleToggleZone = async (z: DeliveryZone) => {
    await apiRequest(`/api/admin/zones/${z.id}`, {
      method: 'PATCH',
      requireToken: true,
      body: JSON.stringify({ isActive: !z.isActive }),
    });
    await onReload();
  };

  const handleAddRider = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await apiRequest('/api/admin/riders', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          fullName: rName,
          phone: rPhone,
          password: rPass,
          vehicleType: rVehicle,
          vehicleNumber: rPlate,
          compensationMode: rCompMode,
          monthlySalaryNpr: Number(rSalary) || 0,
          deliveryFeeSharePercent: Number(rFeeShare) || 0,
          perDeliveryFixedNpr: Number(rPerOrder) || 0,
          chaiCommissionType: rChaiType,
          chaiCommissionValue: Number(rChaiVal) || 0,
          payoutCycle: rCycle,
        }),
      });
      setRName('');
      setRPhone('');
      setRPass('');
      setRPlate('');
      setMsg('Delivery partner registered with Salary / Commission plan. Ready for Delivery Portal & Payroll.');
      await onReload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not add delivery partner.');
    }
  };

  const startEditRiderPlan = (r: AdminRider) => {
    setEditingRiderId(r.id);
    setErMode(r.compensationMode || 'SALARY_PLUS_COMMISSION');
    setErSalary(String(r.monthlySalaryNpr ?? 12000));
    setErFeeShare(String(r.deliveryFeeSharePercent ?? 50));
    setErPerOrder(String(r.perDeliveryFixedNpr ?? 10));
    setErChaiType(r.chaiCommissionType || 'PER_CUP');
    setErChaiVal(String(r.chaiCommissionValue ?? 2));
    setErCycle(r.payoutCycle || 'MONTHLY');
  };

  const handleSaveRiderPlan = async (riderId: number) => {
    setMsg(null);
    try {
      await apiRequest(`/api/admin/riders/${riderId}`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({
          compensationMode: erMode,
          monthlySalaryNpr: Number(erSalary) || 0,
          deliveryFeeSharePercent: Number(erFeeShare) || 0,
          perDeliveryFixedNpr: Number(erPerOrder) || 0,
          chaiCommissionType: erChaiType,
          chaiCommissionValue: Number(erChaiVal) || 0,
          payoutCycle: erCycle,
        }),
      });
      setEditingRiderId(null);
      setMsg('Rider salary & commission plan updated.');
      await onReload();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not save pay plan.');
    }
  };

  const showNewSalary = rCompMode === 'SALARY' || rCompMode === 'SALARY_PLUS_COMMISSION';
  const showNewComm = rCompMode === 'COMMISSION' || rCompMode === 'SALARY_PLUS_COMMISSION';
  const showEditSalary = erMode === 'SALARY' || erMode === 'SALARY_PLUS_COMMISSION';
  const showEditComm = erMode === 'COMMISSION' || erMode === 'SALARY_PLUS_COMMISSION';

  return (
    <div className="space-y-8">
      {msg && <p className="text-xs text-[#2D5A3D] bg-[#F4FAF6] p-3 rounded-lg border border-[#CBE0D1]">{msg}</p>}

      {/* Birgunj Delivery Zones & Charges */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
        <div>
          <h2 className="font-sans text-base font-semibold text-[#231710]">
            Birgunj Delivery Zones & Delivery Charges
          </h2>
          <p className="text-xs text-[#6B584B] mt-0.5">
            Set area-wise delivery charges (NPR) and free delivery thresholds. Edit any zone rate inline anytime.
          </p>
        </div>

        <form onSubmit={handleAddZone} className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
          <input
            type="text"
            required
            value={zName}
            onChange={(e) => setZName(e.target.value)}
            placeholder="Zone Name (e.g. Murli)"
            className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="text"
            value={zDesc}
            onChange={(e) => setZDesc(e.target.value)}
            placeholder="Area landmarks"
            className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            required
            min={0}
            value={zFee}
            onChange={(e) => setZFee(e.target.value)}
            placeholder="Charge NPR"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            min={0}
            value={zFreeMin}
            onChange={(e) => setZFreeMin(e.target.value)}
            placeholder="Free Min NPR"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <button type="submit" className="px-3 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold">
            Add Zone
          </button>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                <th className="py-2.5 px-3">Zone</th>
                <th className="py-2.5 px-3 text-right">Delivery Charge</th>
                <th className="py-2.5 px-3 text-right">Free Min</th>
                <th className="py-2.5 px-3 text-right">ETA</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4EFE6]">
              {zones.map((z) => {
                const isEditing = editingZoneId === z.id;
                return (
                  <tr key={z.id}>
                    <td className="py-2.5 px-3">
                      <p className="font-medium text-[#231710]">{z.name}</p>
                      <p className="text-xs text-[#6B584B]">{z.areaDescription}</p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editZoneFee}
                          onChange={(e) => setEditZoneFee(e.target.value)}
                          aria-label={`Delivery charge for ${z.name}`}
                          className="w-20 px-2 py-1 text-xs rounded border border-[#2D5A3D] bg-white text-right"
                        />
                      ) : (
                        formatNpr(z.deliveryChargeNpr)
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min={0}
                          value={editZoneFreeMin}
                          onChange={(e) => setEditZoneFreeMin(e.target.value)}
                          aria-label={`Free delivery minimum for ${z.name}`}
                          className="w-20 px-2 py-1 text-xs rounded border border-[#2D5A3D] bg-white text-right"
                        />
                      ) : (
                        formatNpr(z.freeDeliveryMinOrderNpr)
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {isEditing ? (
                        <input
                          type="number"
                          min={10}
                          value={editZoneEta}
                          onChange={(e) => setEditZoneEta(e.target.value)}
                          aria-label={`ETA minutes for ${z.name}`}
                          className="w-16 px-2 py-1 text-xs rounded border border-[#2D5A3D] bg-white text-right"
                        />
                      ) : (
                        `${z.estimatedMinutes}m`
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap space-x-2">
                      {isEditing ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleSaveZoneRates(z.id)}
                            className="px-2.5 py-1 rounded bg-[#2D5A3D] text-white text-xs font-semibold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingZoneId(null)}
                            className="text-xs text-[#6B584B]"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => startEditZone(z)}
                            className="text-xs font-semibold text-[#3B2314] hover:underline"
                          >
                            Edit Rate
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleZone(z)}
                            className={`text-xs font-semibold ${z.isActive ? 'text-[#2D5A3D]' : 'text-[#9E3A2F]'}`}
                          >
                            {z.isActive ? 'Active' : 'Paused'}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delivery Personnel + Salary & Commission Setup */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-5">
        <div>
          <h2 className="font-sans text-base font-semibold text-[#231710]">
            Delivery Personnel — Salary & Commission Setup
          </h2>
          <p className="text-xs text-[#6B584B] mt-0.5">
            Assign each delivery boy a <strong>Fixed Salary</strong>, <strong>Commission Only</strong> (delivery charge share + chai rate/cup commission), or <strong>Salary + Commission</strong> hybrid plan.
          </p>
        </div>

        <form onSubmit={handleAddRider} className="space-y-3 p-4 rounded-xl bg-[#FAF8F4] border border-[#EFE8DC]">
          <p className="text-xs font-semibold text-[#231710]">Register New Delivery Boy</p>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
            <input
              type="text"
              required
              value={rName}
              onChange={(e) => setRName(e.target.value)}
              placeholder="Rider Full Name *"
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
            />
            <input
              type="tel"
              required
              value={rPhone}
              onChange={(e) => setRPhone(e.target.value)}
              placeholder="Mobile (98...) *"
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
            />
            <input
              type="password"
              required
              minLength={6}
              value={rPass}
              onChange={(e) => setRPass(e.target.value)}
              placeholder="Login Password *"
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
            />
            <input
              type="text"
              value={rVehicle}
              onChange={(e) => setRVehicle(e.target.value)}
              placeholder="Scooter / Bike"
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
            />
            <input
              type="text"
              value={rPlate}
              onChange={(e) => setRPlate(e.target.value)}
              placeholder="Plate No."
              className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <div className="sm:col-span-2">
              <label htmlFor="new-rider-mode" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                Pay Structure
              </label>
              <select
                id="new-rider-mode"
                value={rCompMode}
                onChange={(e) => setRCompMode(e.target.value as CompensationMode)}
                className="w-full px-3 py-2 rounded-lg border border-[#D8CCB8] bg-white"
              >
                <option value="SALARY">Fixed Salary Only</option>
                <option value="COMMISSION">Commission Only (Delivery + Chai)</option>
                <option value="SALARY_PLUS_COMMISSION">Salary + Commission (Both)</option>
              </select>
            </div>

            {showNewSalary && (
              <div>
                <label htmlFor="new-rider-salary" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                  Monthly Salary (NPR)
                </label>
                <input
                  id="new-rider-salary"
                  type="number"
                  min={0}
                  value={rSalary}
                  onChange={(e) => setRSalary(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                />
              </div>
            )}

            {showNewComm && (
              <>
                <div>
                  <label htmlFor="new-rider-feeshare" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                    Delivery Charge %
                  </label>
                  <input
                    id="new-rider-feeshare"
                    type="number"
                    min={0}
                    max={100}
                    value={rFeeShare}
                    onChange={(e) => setRFeeShare(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="new-rider-perorder" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                    Fixed Rs. / Delivery
                  </label>
                  <input
                    id="new-rider-perorder"
                    type="number"
                    min={0}
                    value={rPerOrder}
                    onChange={(e) => setRPerOrder(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="new-rider-chaitype" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                    Chai Rate Commission
                  </label>
                  <select
                    id="new-rider-chaitype"
                    value={rChaiType}
                    onChange={(e) => setRChaiType(e.target.value as ChaiCommissionType)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#D8CCB8] bg-white"
                  >
                    <option value="NONE">None</option>
                    <option value="PER_CUP">Rs. per Cup</option>
                    <option value="PERCENT_OF_SUBTOTAL">% of Chai Subtotal</option>
                  </select>
                </div>
                {rChaiType !== 'NONE' && (
                  <div>
                    <label htmlFor="new-rider-chaival" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                      {rChaiType === 'PER_CUP' ? 'Rs. per Cup' : '% of Chai Sales'}
                    </label>
                    <input
                      id="new-rider-chaival"
                      type="number"
                      min={0}
                      step="0.5"
                      value={rChaiVal}
                      onChange={(e) => setRChaiVal(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <label htmlFor="new-rider-cycle" className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                Payout Cycle
              </label>
              <select
                id="new-rider-cycle"
                value={rCycle}
                onChange={(e) => setRCycle(e.target.value as PayoutCycle)}
                className="w-full px-2.5 py-2 rounded-lg border border-[#D8CCB8] bg-white"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="BIWEEKLY">Bi-Weekly (15d)</option>
                <option value="WEEKLY">Weekly</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold">
              Register Rider & Save Pay Plan
            </button>
          </div>
        </form>

        {riders.length === 0 ? (
          <p className="text-xs text-[#6B584B]">No delivery personnel registered yet. Add your first Birgunj rider above.</p>
        ) : (
          <div className="space-y-3">
            {riders.map((r) => {
              const isEditing = editingRiderId === r.id;
              return (
                <div key={r.id} className="rounded-xl border border-[#EFE8DC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-sm text-[#231710]">
                        {r.fullName}{' '}
                        <span className="font-mono text-xs font-normal text-[#6B584B]">({r.phone})</span>
                      </p>
                      <p className="text-xs text-[#6B584B]">
                        {r.vehicleType} {r.vehicleNumber} · {r.totalDeliveries} completed deliveries
                      </p>
                      <p className="text-xs text-[#2D5A3D] font-medium mt-0.5">
                        {COMPENSATION_MODE_LABELS[r.compensationMode || 'SALARY_PLUS_COMMISSION']} ({r.payoutCycle || 'MONTHLY'}):{' '}
                        <span className="text-[#3B2314]">{summarizeCompensationPlan(r)}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => (isEditing ? setEditingRiderId(null) : startEditRiderPlan(r))}
                      className="px-3 py-1.5 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] text-xs font-semibold text-[#231710] hover:bg-[#EFE8DC]"
                    >
                      {isEditing ? 'Close Editor' : 'Edit Salary / Commission'}
                    </button>
                  </div>

                  {isEditing && (
                    <div className="pt-3 border-t border-[#EFE8DC] space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Pay Structure</label>
                          <select
                            value={erMode}
                            onChange={(e) => setErMode(e.target.value as CompensationMode)}
                            className="w-full px-2.5 py-2 rounded-lg border border-[#D8CCB8] bg-white"
                          >
                            <option value="SALARY">Fixed Salary Only</option>
                            <option value="COMMISSION">Commission Only</option>
                            <option value="SALARY_PLUS_COMMISSION">Salary + Commission</option>
                          </select>
                        </div>

                        {showEditSalary && (
                          <div>
                            <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Monthly Salary (NPR)</label>
                            <input
                              type="number"
                              min={0}
                              value={erSalary}
                              onChange={(e) => setErSalary(e.target.value)}
                              className="w-full px-2.5 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                            />
                          </div>
                        )}

                        {showEditComm && (
                          <>
                            <div>
                              <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Delivery Charge %</label>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={erFeeShare}
                                onChange={(e) => setErFeeShare(e.target.value)}
                                className="w-full px-2.5 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Fixed Rs./Order</label>
                              <input
                                type="number"
                                min={0}
                                value={erPerOrder}
                                onChange={(e) => setErPerOrder(e.target.value)}
                                className="w-full px-2.5 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Chai Commission</label>
                              <select
                                value={erChaiType}
                                onChange={(e) => setErChaiType(e.target.value as ChaiCommissionType)}
                                className="w-full px-2.5 py-2 rounded-lg border border-[#D8CCB8] bg-white"
                              >
                                <option value="NONE">None</option>
                                <option value="PER_CUP">Rs. per Cup</option>
                                <option value="PERCENT_OF_SUBTOTAL">% of Chai Rate</option>
                              </select>
                            </div>
                            {erChaiType !== 'NONE' && (
                              <div>
                                <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">
                                  {erChaiType === 'PER_CUP' ? 'Rs. / Cup' : '% Chai Sales'}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.5"
                                  value={erChaiVal}
                                  onChange={(e) => setErChaiVal(e.target.value)}
                                  className="w-full px-2.5 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-white"
                                />
                              </div>
                            )}
                          </>
                        )}

                        <div>
                          <label className="block text-[11px] font-medium text-[#4A3B31] mb-1">Cycle</label>
                          <select
                            value={erCycle}
                            onChange={(e) => setErCycle(e.target.value as PayoutCycle)}
                            className="w-full px-2.5 py-2 rounded-lg border border-[#D8CCB8] bg-white"
                          >
                            <option value="MONTHLY">Monthly</option>
                            <option value="BIWEEKLY">Bi-Weekly</option>
                            <option value="WEEKLY">Weekly</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingRiderId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#D8CCB8] text-xs text-[#6B584B]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveRiderPlan(r.id)}
                          className="px-4 py-1.5 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold"
                        >
                          Save Pay Plan
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminCouponsPanel({
  coupons,
  onReload,
}: {
  coupons: AdminCoupon[];
  onReload: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [desc, setDesc] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENTAGE' | 'FIXED'>('PERCENTAGE');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrderNpr, setMinOrderNpr] = useState('200');
  const [maxDiscountNpr, setMaxDiscountNpr] = useState('100');
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/coupons', {
      method: 'POST',
      requireToken: true,
      body: JSON.stringify({
        code,
        description: desc,
        discountType,
        discountValue: Number(discountValue),
        minOrderNpr: Number(minOrderNpr),
        maxDiscountNpr: maxDiscountNpr ? Number(maxDiscountNpr) : null,
        firstOrderOnly,
      }),
    });
    setCode('');
    setDesc('');
    await onReload();
  };

  const handleToggle = async (c: AdminCoupon) => {
    await apiRequest(`/api/admin/coupons/${c.id}`, {
      method: 'PATCH',
      requireToken: true,
      body: JSON.stringify({ isActive: !c.isActive }),
    });
    await onReload();
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleCreate} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4">
        <h2 className="font-sans text-base font-semibold text-[#231710]">Create Promotional Coupon</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <input
            type="text"
            required
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Code (e.g. BIRGUNJ20)"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as 'PERCENTAGE' | 'FIXED')}
            className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          >
            <option value="PERCENTAGE">Percentage (%)</option>
            <option value="FIXED">Fixed Amount (NPR)</option>
          </select>
          <input
            type="number"
            required
            min={1}
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            placeholder="Value"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            min={0}
            value={minOrderNpr}
            onChange={(e) => setMinOrderNpr(e.target.value)}
            placeholder="Min Order NPR"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            min={0}
            value={maxDiscountNpr}
            onChange={(e) => setMaxDiscountNpr(e.target.value)}
            placeholder="Max Cap NPR"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <button type="submit" className="px-3 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold">
            Create Coupon
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <input
            type="text"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Short promo description"
            className="flex-1 min-w-[240px] px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <label className="flex items-center gap-1.5 text-xs text-[#4A3B31]">
            <input
              type="checkbox"
              checked={firstOrderOnly}
              onChange={(e) => setFirstOrderOnly(e.target.checked)}
              className="accent-[#2D5A3D]"
            />
            First-order only
          </label>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
              <th className="py-3 px-5">Code</th>
              <th className="py-3 px-4">Discount</th>
              <th className="py-3 px-4 text-right">Min Order</th>
              <th className="py-3 px-4 text-right">Used</th>
              <th className="py-3 px-5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F4EFE6]">
            {coupons.map((c) => (
              <tr key={c.id}>
                <td className="py-3 px-5">
                  <p className="font-mono font-semibold text-[#231710]">{c.code}</p>
                  <p className="text-xs text-[#6B584B]">{c.description}</p>
                </td>
                <td className="py-3 px-4 font-mono tabular-nums text-xs">
                  {c.discountType === 'PERCENTAGE' ? `${c.discountValue}%` : formatNpr(c.discountValue)}
                  {c.maxDiscountNpr ? ` (max ${formatNpr(c.maxDiscountNpr)})` : ''}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{formatNpr(c.minOrderNpr)}</td>
                <td className="py-3 px-4 text-right font-mono tabular-nums">{c.usedCount}</td>
                <td className="py-3 px-5 text-right">
                  <button
                    type="button"
                    onClick={() => handleToggle(c)}
                    className={`text-xs font-semibold ${c.isActive ? 'text-[#2D5A3D]' : 'text-[#9E3A2F]'}`}
                  >
                    {c.isActive ? 'Active' : 'Inactive'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
