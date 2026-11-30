import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Lock, LogOut, PlusCircle, ShieldAlert, Store, UserCheck } from 'lucide-react';
import { apiFetch, formatINR, setAccessToken, type EnrichedProduct } from '../lib/api.ts';
import type {
  RestockForecastItem,
  RestockForecastResult,
} from '../lib/restockPrediction.ts';
import type { AIDecisionLog, ListingReport, UserProfile } from '../types/commerce.ts';
import { RestockPredictionWidget } from './RestockPredictionWidget.tsx';
import { useToast } from './ToastProvider.tsx';

interface WorkspaceViewProps {
  products: EnrichedProduct[];
  onRefreshCatalog: () => void;
}

interface AdminOverview {
  reports: ListingReport[];
  aiLogs: AIDecisionLog[];
  aiCost: { spentInr: number; capInr: number; totalDecisions: number };
  auditLogs: Array<{ id: string; actor: string; action: string; target: string; timestamp: string }>;
  priceAlertsCount: number;
  ordersCount: number;
  gmvInr: number;
  restockForecast: RestockForecastResult;
}

export function WorkspaceView({ products, onRefreshCatalog }: WorkspaceViewProps) {
  const { notify } = useToast();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [authTab, setAuthTab] = useState<'login' | 'register' | 'claim'>('login');

  // Auth inputs
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [regRole, setRegRole] = useState<'customer' | 'seller'>('seller');
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  // Seller add-product state
  const [prodTitle, setProdTitle] = useState('');
  const [prodSub, setProdSub] = useState('');
  const [prodCat, setProdCat] = useState<'Gifts & Sport' | 'Study & Workspace' | 'Apparel' | 'Audio & Tech' | 'Home & Brew'>('Home & Brew');
  const [prodPrice, setProdPrice] = useState('1890');
  const [prodMrp, setProdMrp] = useState('2190');
  const [prodStock, setProdStock] = useState('15');
  const [prodMat, setProdMat] = useState('Hand-glazed stoneware & reclaimed teak');
  const [sellerStatus, setSellerStatus] = useState<string | null>(null);

  // Admin overview & restock prediction state
  const [adminData, setAdminData] = useState<AdminOverview | null>(null);
  const [safetyBufferDays, setSafetyBufferDays] = useState<number>(5);
  const [loadingBuffer, setLoadingBuffer] = useState(false);
  const [restockingProductId, setRestockingProductId] = useState<string | null>(null);

  const loadAuthStatus = async () => {
    try {
      const status = await apiFetch<{
        authenticated: boolean;
        user: UserProfile | null;
        adminConfigured: boolean;
      }>('/api/auth/status');
      setUser(status.user);
      setAdminConfigured(status.adminConfigured);
      if (!status.authenticated && !status.adminConfigured) {
        setAuthTab('claim');
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAuthStatus();
  }, []);

  const fetchAdminOverview = useCallback(async (bufferDays: number) => {
    setLoadingBuffer(true);
    try {
      const fresh = await apiFetch<AdminOverview>(
        `/api/admin/overview?safetyBufferDays=${bufferDays}`
      );
      setAdminData(fresh);
    } catch {
      // ignore
    } finally {
      setLoadingBuffer(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      fetchAdminOverview(safetyBufferDays);
    } else {
      setAdminData(null);
    }
  }, [user, safetyBufferDays, fetchAdminOverview]);

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthMessage(null);
    try {
      const endpoint =
        authTab === 'claim'
          ? '/api/auth/claim-admin'
          : authTab === 'register'
          ? '/api/auth/register'
          : '/api/auth/login';

      const body =
        authTab === 'login'
          ? { email, password }
          : authTab === 'claim'
          ? { email, name, password }
          : { email, name, password, role: regRole };

      const resp = await apiFetch<{ user: UserProfile; accessToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setAccessToken(resp.accessToken);
      setUser(resp.user);
      setAdminConfigured(true);
      setPassword('');
    } catch (err) {
      setAuthMessage(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    setUser(null);
    setAdminData(null);
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    setSellerStatus(null);
    try {
      await apiFetch('/api/seller/products', {
        method: 'POST',
        body: JSON.stringify({
          title: prodTitle,
          subtitle: prodSub,
          category: prodCat,
          price: Number(prodPrice),
          mrp: Number(prodMrp),
          stock: Number(prodStock),
          materials: prodMat,
        }),
      });
      setProdTitle('');
      setProdSub('');
      setSellerStatus('Product published to Kora catalog with automatic price-history ledger.');
      onRefreshCatalog();
      if (user?.role === 'admin') {
        fetchAdminOverview(safetyBufferDays);
      }
    } catch (err) {
      setSellerStatus(err instanceof Error ? err.message : 'Unable to add product.');
    }
  };

  const handleUpdateStock = async (productId: string, nextStock: number) => {
    try {
      await apiFetch(`/api/seller/products/${productId}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ stock: Math.max(0, nextStock) }),
      });
      onRefreshCatalog();
      if (user?.role === 'admin') {
        fetchAdminOverview(safetyBufferDays);
      }
    } catch {
      // ignore
    }
  };

  const handleScheduleRestock = async (item: RestockForecastItem) => {
    setRestockingProductId(item.productId);
    try {
      const resp = await apiFetch<{
        addedQuantity: number;
        newTotalStock: number;
        restockForecast: RestockForecastResult;
      }>(`/api/admin/restock/${item.productId}`, {
        method: 'POST',
        body: JSON.stringify({
          quantity: item.suggestedReorderQty,
          safetyBufferDays,
        }),
      });
      setAdminData((prev) =>
        prev ? { ...prev, restockForecast: resp.restockForecast } : prev
      );
      onRefreshCatalog();
      notify({
        id: `restock-${item.productId}`,
        variant: 'info',
        title: `Restock scheduled — ${item.title}`,
        description: `Added +${resp.addedQuantity} units (${resp.newTotalStock} total on hand). Stockout forecast recalculated.`,
      });
    } catch (err) {
      notify({
        variant: 'error',
        title: 'Could not schedule restock',
        description: err instanceof Error ? err.message : 'Try again in a moment.',
      });
    } finally {
      setRestockingProductId(null);
    }
  };

  const handleResolveReport = async (reportId: string, status: 'open' | 'investigating' | 'resolved') => {
    try {
      await apiFetch(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await fetchAdminOverview(safetyBufferDays);
    } catch {
      // ignore
    }
  };

  return (
    <section className="py-12 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#6B675F] dark:text-[#A7A094]">
              Role-based access control · Server-verified sessions
            </p>
            <h1 className="mt-1 font-editorial text-3xl sm:text-4xl text-[#1C1B18] dark:text-[#F5F2EB]">
              Seller & Admin Workspace
            </h1>
          </div>

          {user && (
            <div className="flex items-center gap-3 text-xs">
              <span className="text-[#6B675F] dark:text-[#A7A094]">
                Signed in as <strong className="text-[#1C1B18] dark:text-[#F5F2EB]">{user.name}</strong> ({user.role})
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 hover:border-[#E8715A] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          )}
        </div>

        {/* Auth / First-Run Admin Claim Panel */}
        {!user && (
          <div className="max-w-xl p-6 sm:p-8 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
            <div className="flex items-center gap-2 pb-5 border-b border-[#1C1B18]/8 dark:border-[#F5F2EB]/10">
              {!adminConfigured && (
                <button
                  type="button"
                  onClick={() => setAuthTab('claim')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    authTab === 'claim' ? 'bg-[#1F4D3A] text-white' : 'text-[#6B675F] dark:text-[#A7A094]'
                  }`}
                >
                  First-run Admin Setup
                </button>
              )}
              <button
                type="button"
                onClick={() => setAuthTab('login')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  authTab === 'login' ? 'bg-[#1F4D3A] text-white' : 'text-[#6B675F] dark:text-[#A7A094]'
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setAuthTab('register')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                  authTab === 'register' ? 'bg-[#1F4D3A] text-white' : 'text-[#6B675F] dark:text-[#A7A094]'
                }`}
              >
                Create Seller / Customer Account
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-5 space-y-4">
              {authTab === 'claim' && (
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094] leading-relaxed">
                  No <code className="font-mono">ADMIN_PASSCODE</code> secret is set yet. Claim the store’s Admin account once with a strong password (8+ characters); this route locks automatically after setup.
                </p>
              )}

              {(authTab === 'register' || authTab === 'claim') && (
                <div>
                  <label htmlFor="ws-name" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                    Full name or workshop name
                  </label>
                  <input
                    id="ws-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={authTab === 'claim' ? 'Store Owner' : 'Deccan Pottery Studio'}
                    className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                </div>
              )}

              <div>
                <label htmlFor="ws-email" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Email address
                </label>
                <input
                  id="ws-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@kora.shop"
                  className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label htmlFor="ws-pass" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                  Password {authTab !== 'login' && '(min 8 characters)'}
                </label>
                <input
                  id="ws-pass"
                  type="password"
                  required
                  minLength={authTab === 'login' ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              {authTab === 'register' && (
                <div>
                  <label htmlFor="ws-role" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">
                    Account role
                  </label>
                  <select
                    id="ws-role"
                    value={regRole}
                    onChange={(e) => setRegRole(e.target.value as 'customer' | 'seller')}
                    className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  >
                    <option value="seller">Seller (Manage products & inventory)</option>
                    <option value="customer">Customer (Orders & AI fit profile)</option>
                  </select>
                </div>
              )}

              {authMessage && (
                <p role="alert" className="text-xs font-medium text-[#B83B24] dark:text-[#F59D8C]">
                  {authMessage}
                </p>
              )}

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>
                  {authTab === 'claim'
                    ? 'Claim Admin Account'
                    : authTab === 'register'
                    ? 'Create Account'
                    : 'Sign in'}
                </span>
              </button>
            </form>
          </div>
        )}

        {/* Seller Dashboard (accessible to seller & admin roles) */}
        {user && (user.role === 'seller' || user.role === 'admin') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <form
              onSubmit={handleAddProduct}
              className="lg:col-span-5 p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 space-y-4"
            >
              <div className="flex items-center gap-2">
                <PlusCircle className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  Add Verified Product
                </h2>
              </div>

              <div>
                <label htmlFor="sp-title" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Title</label>
                <input
                  id="sp-title"
                  type="text"
                  required
                  value={prodTitle}
                  onChange={(e) => setProdTitle(e.target.value)}
                  placeholder="Hand-Thrown Terracotta Carafe"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div>
                <label htmlFor="sp-sub" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Honest subtitle</label>
                <input
                  id="sp-sub"
                  type="text"
                  required
                  value={prodSub}
                  onChange={(e) => setProdSub(e.target.value)}
                  placeholder="1-litre unglazed natural cooling water carafe with cork stopper"
                  className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sp-cat" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Category</label>
                  <select
                    id="sp-cat"
                    value={prodCat}
                    onChange={(e) => setProdCat(e.target.value as typeof prodCat)}
                    className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  >
                    <option value="Gifts & Sport">Gifts & Sport</option>
                    <option value="Study & Workspace">Study & Workspace</option>
                    <option value="Apparel">Apparel</option>
                    <option value="Audio & Tech">Audio & Tech</option>
                    <option value="Home & Brew">Home & Brew</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sp-stock" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Initial stock</label>
                  <input
                    id="sp-stock"
                    type="number"
                    required
                    min={1}
                    value={prodStock}
                    onChange={(e) => setProdStock(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm tabular-nums rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sp-price" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Selling price (₹)</label>
                  <input
                    id="sp-price"
                    type="number"
                    required
                    min={100}
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm tabular-nums rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                </div>
                <div>
                  <label htmlFor="sp-mrp" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">MRP (₹)</label>
                  <input
                    id="sp-mrp"
                    type="number"
                    required
                    min={100}
                    value={prodMrp}
                    onChange={(e) => setProdMrp(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-sm tabular-nums rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="sp-mat" className="block text-xs text-[#6B675F] dark:text-[#A7A094]">Eco materials disclosure (optional)</label>
                <input
                  id="sp-mat"
                  type="text"
                  value={prodMat}
                  onChange={(e) => setProdMat(e.target.value)}
                  className="mt-1 w-full px-3 py-2 text-sm rounded-xl bg-[#FAF7F2] dark:bg-[#14120F] border border-[#1C1B18]/12 dark:border-[#F5F2EB]/15"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-white cursor-pointer"
              >
                Publish listing
              </button>
              {sellerStatus && <p role="status" className="text-xs text-[#1F4D3A] dark:text-[#7AC4A4]">{sellerStatus}</p>}
            </form>

            {/* Inventory Control Table */}
            <div className="lg:col-span-7 p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
              <div className="flex items-center gap-2">
                <Store className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  Live Catalog Inventory
                </h2>
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 text-[#6B675F] dark:text-[#A7A094]">
                      <th className="py-2.5 pr-4 font-medium">Product</th>
                      <th className="py-2.5 px-3 font-medium">Price</th>
                      <th className="py-2.5 px-3 font-medium">Truth</th>
                      <th className="py-2.5 pl-3 font-medium text-right">Stock</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1C1B18]/6 dark:divide-[#F5F2EB]/8 tabular-nums">
                    {products.slice(0, 8).map((p) => {
                      const stock = p.variants[0]?.stock ?? 0;
                      return (
                        <tr key={p.id}>
                          <td className="py-3 pr-4 font-medium text-[#1C1B18] dark:text-[#F5F2EB]">{p.title}</td>
                          <td className="py-3 px-3">{formatINR(p.price)}</td>
                          <td className="py-3 px-3">{p.reviewTruth.truthScore}/100</td>
                          <td className="py-3 pl-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleUpdateStock(p.id, stock - 1)}
                                aria-label={`Decrease stock for ${p.title}`}
                                className="px-2 py-0.5 rounded border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 cursor-pointer"
                              >
                                −
                              </button>
                              <span className="min-w-[24px] text-center font-semibold">{stock}</span>
                              <button
                                type="button"
                                onClick={() => handleUpdateStock(p.id, stock + 1)}
                                aria-label={`Increase stock for ${p.title}`}
                                className="px-2 py-0.5 rounded border border-[#1C1B18]/15 dark:border-[#F5F2EB]/15 cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Admin Panel (strictly role === 'admin') */}
        {user?.role === 'admin' && adminData && (
          <div className="space-y-8">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
              <div className="p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Verified GMV</p>
                <p className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  {formatINR(adminData.gmvInr)}
                </p>
              </div>
              <div className="p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Orders</p>
                <p className="mt-1 font-editorial text-2xl text-[#1C1B18] dark:text-[#F5F2EB]">
                  {adminData.ordersCount}
                </p>
              </div>
              <div className="p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Daily AI Spend vs Cap</p>
                <p className="mt-1 font-editorial text-2xl text-[#1F4D3A] dark:text-[#7AC4A4]">
                  ₹{adminData.aiCost.spentInr} / ₹{adminData.aiCost.capInr}
                </p>
              </div>
              <div className="p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">Open Safety Reports</p>
                <p className="mt-1 font-editorial text-2xl text-[#E8715A]">
                  {adminData.reports.filter((r) => r.status !== 'resolved').length}
                </p>
              </div>
            </div>

            {/* Restock Prediction Widget (Sales Velocity & Reorder Forecasting) */}
            {adminData.restockForecast && (
              <RestockPredictionWidget
                forecast={adminData.restockForecast}
                safetyBufferDays={safetyBufferDays}
                loadingBuffer={loadingBuffer}
                restockingProductId={restockingProductId}
                onChangeSafetyBuffer={setSafetyBufferDays}
                onScheduleRestock={handleScheduleRestock}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Moderation Queue */}
              <div className="p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-[#E8715A]" aria-hidden="true" />
                  <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    Scam Shield Moderation Queue
                  </h2>
                </div>
                <div className="mt-4 space-y-4">
                  {adminData.reports.map((rep) => (
                    <div
                      key={rep.id}
                      className="p-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#24201A] text-xs space-y-2"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">{rep.productTitle}</span>
                        <span className="font-mono text-[#6B675F] dark:text-[#A7A094]">{rep.status}</span>
                      </div>
                      <p className="text-[#6B675F] dark:text-[#A7A094]">{rep.details}</p>
                      <div className="flex items-center gap-2 pt-1">
                        {(['open', 'investigating', 'resolved'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleResolveReport(rep.id, st)}
                            className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                              rep.status === st
                                ? 'border-[#1F4D3A] bg-[#1F4D3A] text-white'
                                : 'border-[#1C1B18]/15 dark:border-[#F5F2EB]/15'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* AI Decision Audit Log */}
              <div className="p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-[#1F4D3A] dark:text-[#7AC4A4]" aria-hidden="true" />
                  <h2 className="font-editorial text-xl text-[#1C1B18] dark:text-[#F5F2EB]">
                    AI Decision & Feedback Log
                  </h2>
                </div>
                <div className="mt-4 space-y-3">
                  {adminData.aiLogs.length === 0 ? (
                    <p className="text-xs text-[#6B675F] dark:text-[#A7A094]">
                      No AI queries logged in this session yet. Try the Concierge, Compare, or Bundle Builder.
                    </p>
                  ) : (
                    adminData.aiLogs.slice(0, 8).map((log) => (
                      <div
                        key={log.id}
                        className="p-3.5 rounded-xl bg-[#FAF7F2] dark:bg-[#24201A] text-xs flex flex-col gap-1"
                      >
                        <div className="flex justify-between gap-2 tabular-nums">
                          <span className="font-semibold text-[#1C1B18] dark:text-[#F5F2EB]">
                            {log.feature} · {log.provider}
                          </span>
                          <span className="text-[#6B675F] dark:text-[#A7A094]">
                            {log.cached ? 'cached' : `${log.latencyMs}ms`} · ₹{log.estimatedCostInr.toFixed(2)}
                          </span>
                        </div>
                        <p className="text-[#6B675F] dark:text-[#A7A094] truncate">“{log.promptSnippet}”</p>
                        <p className="text-[11px] font-mono text-[#6B675F] dark:text-[#A7A094]">
                          Grounded IDs: {log.recommendedIds.join(', ') || 'none'} · Feedback: {log.feedback ?? 'pending'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {user && user.role === 'customer' && (
          <div className="p-6 rounded-[20px] bg-[#FFFFFF] dark:bg-[#1E1B16] border border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 text-sm text-[#6B675F] dark:text-[#A7A094]">
            You are signed in with a <strong>customer</strong> role. Seller inventory tools and Admin moderation require a Seller or Admin account.
          </div>
        )}
      </div>
    </section>
  );
}
