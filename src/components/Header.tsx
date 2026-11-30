import { useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import type { Translations } from '../i18n/translations.ts';

export type ActiveTab = 'shop' | 'bundles' | 'compare' | 'orders' | 'workspace';

interface HeaderProps {
  activeTab: ActiveTab;
  onNavigate: (tab: ActiveTab) => void;
  cartCount: number;
  compareCount: number;
  onOpenCart: () => void;
  t: Translations;
}

/**
 * Strict 3-zone editorial Top Bar:
 * [Brand wordmark] — [5 single-line nav links] — [1 primary Cart action]
 */
export function Header({
  activeTab,
  onNavigate,
  cartCount,
  compareCount,
  onOpenCart,
  t,
}: HeaderProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'shop', label: t.navShop },
    { id: 'bundles', label: t.navBundles },
    { id: 'compare', label: compareCount > 0 ? `${t.navCompare} (${compareCount})` : t.navCompare },
    { id: 'orders', label: t.navOrders },
    { id: 'workspace', label: t.navWorkspace },
  ];

  const handleSelect = (id: ActiveTab) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 bg-[#FAF7F2]/95 dark:bg-[#14120F]/95 backdrop-blur-md border-b border-[#1C1B18]/10 dark:border-[#F5F2EB]/10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            handleSelect('shop');
          }}
          className="font-editorial text-2xl font-medium tracking-tight text-[#1C1B18] dark:text-[#F5F2EB] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1F4D3A]"
        >
          Kora
        </a>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1F4D3A] ${
                  isActive
                    ? 'border-[#1F4D3A] dark:border-[#F2A93B] text-[#1C1B18] dark:text-[#F5F2EB]'
                    : 'border-transparent text-[#6B675F] dark:text-[#A7A094] hover:text-[#1C1B18] dark:hover:text-[#F5F2EB]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action (Cart) + mobile menu trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenCart}
            aria-label={`Open shopping cart, ${cartCount} items`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-[#1F4D3A] hover:bg-[#173C2D] text-[#FAF7F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2A93B]"
          >
            <ShoppingBag className="w-4 h-4" aria-hidden="true" />
            <span className="tabular-nums">
              {t.cartLabel} ({cartCount})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden p-2 rounded-xl text-[#1C1B18] dark:text-[#F5F2EB] hover:bg-[#1C1B18]/5 dark:hover:bg-[#F5F2EB]/10"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-[#1C1B18]/10 dark:border-[#F5F2EB]/10 bg-[#FAF7F2] dark:bg-[#14120F] px-4 py-3 flex flex-col gap-1"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium ${
                activeTab === item.id
                  ? 'bg-[#1F4D3A]/10 dark:bg-[#F2A93B]/15 text-[#1F4D3A] dark:text-[#F2A93B]'
                  : 'text-[#1C1B18] dark:text-[#F5F2EB]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      )}
    </header>
  );
}
