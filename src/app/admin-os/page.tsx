'use client';

import React, { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import ProductPhotoTools from './_components/ProductPhotoTools';
import WebsiteImportPanel from './_components/WebsiteImportPanel';
import ManualOrderForm from './_components/ManualOrderForm';
import UserDetailsModal from './_components/UserDetailsModal';
import { csrfFetch } from '@/lib/csrf';
import {
  getDashboardStats,
  updateSellerStatus,
  updateBrandStatus,
  adminDeleteSeller,
  updateSellerCommission,
  seedTestData,
  createTaxonomy,
  deleteTaxonomy,
  adminCreateUser,
  adminDeleteUser,
  adminUpdateUser,
} from '../actions/seller';
import StoreNameRequests from './_components/StoreNameRequests';
// New admin control-panel tabs — extracted into _components/ to keep the
// main file from growing without bound. These tabs each fetch their own
// data; they don't lean on the shared `data` state below.
import NewSettingsTab from './_components/SettingsTab';
import PluginsTab from './_components/PluginsTab';
import PagesTab from './_components/PagesTab';
import ReviewsTab from './_components/ReviewsTab';
import MarketingTab from './_components/MarketingTab';
import LeadsBank from './_components/LeadsBank';
import SupportTab from './_components/SupportTab';
import MaintenanceTab from './_components/MaintenanceTab';
import ShippingTab from './_components/ShippingTab';
import BannersTab from './_components/BannersTab';
import WhatsAppTab from './_components/WhatsAppTab';
import WahaGatewayTab from './_components/WahaGatewayTab';
import TrackerTab from './_components/TrackerTab';
import WebhooksTab from './_components/WebhooksTab';
import JobsTab from './_components/JobsTab';
import FeatureFlagsTab from './_components/FeatureFlagsTab';
import HealthTab from './_components/HealthTab';
import MobileAppTab from './_components/MobileAppTab';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

import { useConfirm } from '@/providers/ConfirmProvider';
import { useToast } from '@/components/ui/ToastProvider';
import {
  SessionUser,
  SellerProfile,
  User,
  Order,
  AuditLog,
  SystemSettings,
  Payout,
  Category,
  Tag,
  Collection,
  Role,
} from '@/types';
import type { SellerStatus } from '@/generated/client';

// Lightweight version of Product used by the admin Products tab. We don't
// extend the canonical Product type because the admin query returns a
// reduced shape (only the fields we need for the listing).
interface AdminProduct {
  published?: boolean;
  id: string;
  title: string;
  basePrice: number;
  seller?: { id: string; storeName: string } | null;
  category?: { id: string; name: string } | null;
  images?: { url: string; isPrimary?: boolean }[];
  variants?: { id: string; stockCount: number; price: number }[];
}

interface DashboardData {
  sellers: SellerProfile[];
  orders: Order[];
  users: User[];
  products?: AdminProduct[];
  auditLogs: AuditLog[];
  systemSettings: SystemSettings[];
  payouts: Payout[];
  categories: Category[];
  tags: Tag[];
  collections: Collection[];
  pendingSellers: SellerProfile[];
  pendingBrands?: any[];
  stats: {
    revenue: number;
    platformFees: number;
    totalOrders: number;
    totalSellers: number;
    totalUsers: number;
    totalProducts: number;
    todayUsersCount?: number;
    thisMonthSellersCount?: number;
    gmvChangePct?: number;
  };
  error?: string;
  user?: SessionUser;
}

export default function AdminOS() {
  const { data: session } = useSession();
  const currentRole = (session?.user as SessionUser)?.role;
  const isCoAdmin = currentRole === 'CO_ADMIN';
  const router = useRouter();
  const { confirm } = useConfirm();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState('overview');
  // Links like /admin-os?tab=products (e.g. back from editing a product) open that tab.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab) setActiveTab(tab);
  }, []);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    const handleResize = () => {
      if (window.innerWidth > 900) {
        document.documentElement.style.overflow = 'hidden';
        document.body.style.overflow = 'hidden';
      } else {
        document.documentElement.style.overflow = '';
        document.body.style.overflow = '';
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    };
  }, []);

  // Access control - redirect non-admins
  useEffect(() => {
    const role = (session?.user as SessionUser)?.role;
    if (session && role !== 'ADMIN' && role !== 'CO_ADMIN') {
      router.push('/dashboard');
    }
  }, [session, router]);

  // Restrict co-admins to only authorized tabs
  useEffect(() => {
    const allowed = ['overview', 'sellers', 'users', 'products', 'orders', 'payouts', 'analytics'];
    if (isCoAdmin && !allowed.includes(activeTab)) {
      setActiveTab('overview');
    }
  }, [isCoAdmin, activeTab]);
  const [seedLoading, setSeedLoading] = useState(false);

  // Taxonomy Form State
  const [taxType, setTaxType] = useState<'category' | 'tag' | 'collection'>('category');
  const [taxName, setTaxName] = useState('');

  // Selected Seller Modal State
  const [selectedSeller, setSelectedSeller] = useState<any>(null);

  // Selected Brand Modal State
  const [selectedBrand, setSelectedBrand] = useState<any>(null);

  // Create User Modal State
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [createUserLoading, setCreateUserLoading] = useState(false);
  const [createUserForm, setCreateUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'BUYER' as Role,
    storeName: '',
  });
  const [createUserError, setCreateUserError] = useState<string | null>(null);

  // Edit User Modal State
  const [showEditUser, setShowEditUser] = useState(false);
  const [editUserLoading, setEditUserLoading] = useState(false);
  const [editUserForm, setEditUserForm] = useState({
    id: '',
    name: '',
    email: '',
    role: 'BUYER' as Role,
  });
  const [editUserError, setEditUserError] = useState<string | null>(null);

  const refreshData = async () => {
    setLoading(true);
    try {
      const res = (await getDashboardStats()) as unknown as DashboardData;
      if (res?.error) {
        setError(res.error);
        return;
      }
      setData(res);
    } catch (err: unknown) {
      const error = err as Error;
      setError(error.message || 'Unauthorized');
    } finally {
      setLoading(false);
    }
  };

  const handleStatusUpdate = async (sellerId: string, status: SellerStatus) => {
    setActionLoading(sellerId);
    try {
      const res = (await updateSellerStatus(sellerId, status)) as { error?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Update Failed', description: res.error });
        return;
      }
      toast({
        variant: 'success',
        title: 'Status Updated',
        description: `Seller status updated to ${status}.`,
      });
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({
        variant: 'error',
        title: 'Update Failed',
        description: error.message || 'Failed to update status',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleBrandStatusUpdate = async (
    brandId: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  ) => {
    setActionLoading(brandId);
    try {
      const res = (await updateBrandStatus(brandId, status)) as { error?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Update Failed', description: res.error });
        return;
      }
      toast({
        variant: 'success',
        title: status === 'ACTIVE' ? 'Brand Approved' : 'Brand Rejected',
        description: `Brand status updated to ${status}.`,
      });
      setSelectedBrand(null);
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({
        variant: 'error',
        title: 'Update Failed',
        description: error.message || 'Failed to update brand status',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleDeleteSeller = async (seller: any) => {
    const confirmed = await confirm({
      title: 'Delete Seller Account',
      message: `Are you sure you want to delete seller account "${seller.storeName}" (${seller.user?.email || seller.user?.name || 'No email'})? This action cannot be undone.`,
      type: 'danger',
    });
    if (!confirmed) return;

    setActionLoading(seller.id);
    try {
      const res = (await adminDeleteSeller(seller.id)) as { error?: string; message?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Delete Failed', description: res.error });
        return;
      }
      toast({
        variant: 'success',
        title: 'Account Deleted',
        description: res?.message || 'Seller account deleted successfully.',
      });
      if (selectedSeller?.id === seller.id) {
        setSelectedSeller(null);
      }
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({
        variant: 'error',
        title: 'Delete Failed',
        description: error.message || 'Failed to delete seller account.',
      });
    } finally {
      setActionLoading(null);
    }
  };

  const handleCreateTaxonomy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = (await createTaxonomy(taxType, { name: taxName })) as { error?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Creation Failed', description: res.error });
        return;
      }
      toast({
        variant: 'success',
        title: 'Created Successfully',
        description: 'Taxonomy created successfully.',
      });
      setTaxName('');
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({ variant: 'error', title: 'Error', description: error.message });
    }
  };

  const handleDeleteTaxonomy = async (type: 'category' | 'tag' | 'collection', id: string) => {
    const confirmed = await confirm({
      title: 'Delete Taxonomy',
      message: 'Are you sure you want to delete this taxonomy?',
      type: 'danger',
    });
    if (!confirmed) return;
    try {
      const res = (await deleteTaxonomy(type, id)) as { error?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Delete Failed', description: res.error });
        return;
      }
      toast({
        variant: 'success',
        title: 'Deleted Successfully',
        description: 'Taxonomy deleted successfully.',
      });
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({ variant: 'error', title: 'Error', description: error.message });
    }
  };

  const handleSeed = async () => {
    setSeedLoading(true);
    try {
      const res = (await seedTestData()) as { error?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Seeding Failed', description: res.error });
        return;
      }
      await refreshData();
      toast({
        variant: 'success',
        title: 'Seeding Complete',
        description: 'System seeded with full operational data.',
      });
    } catch (err: unknown) {
      const error = err as Error;
      toast({ variant: 'error', title: 'Error', description: error.message });
    } finally {
      setSeedLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateUserLoading(true);
    setCreateUserError(null);
    try {
      const res = (await adminCreateUser(createUserForm)) as { error?: string };
      if (res?.error) {
        setCreateUserError(res.error);
        return;
      }
      setShowCreateUser(false);
      setCreateUserForm({ name: '', email: '', password: '', role: 'BUYER', storeName: '' });
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      setCreateUserError(error.message || 'Failed to create user.');
    } finally {
      setCreateUserLoading(false);
    }
  };

  const handleDeleteUser = async (userId: string, email: string) => {
    const confirmed = await confirm({
      title: 'Delete User',
      message: `Delete account "${email}"? This cannot be undone.`,
      type: 'danger',
    });
    if (!confirmed) return;
    try {
      const res = (await adminDeleteUser(userId)) as { error?: string; message?: string };
      if (res?.error) {
        toast({ variant: 'error', title: 'Delete Failed', description: res.error });
        return;
      }
      if (res?.message) {
        toast({ variant: 'success', title: 'Success', description: res.message });
      }
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      toast({
        variant: 'error',
        title: 'Error',
        description: error.message || 'Failed to delete user.',
      });
    }
  };

  const handleEditClick = (user: User) => {
    setEditUserForm({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    });
    setEditUserError(null);
    setShowEditUser(true);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditUserLoading(true);
    setEditUserError(null);
    try {
      const res = (await adminUpdateUser(editUserForm.id, {
        name: editUserForm.name,
        email: editUserForm.email,
        role: editUserForm.role,
      })) as { error?: string };
      if (res?.error) {
        setEditUserError(res.error);
        return;
      }
      setShowEditUser(false);
      await refreshData();
    } catch (err: unknown) {
      const error = err as Error;
      setEditUserError(error.message || 'Failed to update user.');
    } finally {
      setEditUserLoading(false);
    }
  };

  useEffect(() => {
    refreshData();
  }, []);

  if (!mounted || (loading && !data))
    return (
      <div className="flex h-screen bg-[#f8fafc]">
        {/* Skeleton sidebar */}
        <div className="w-56 bg-[#1a1a2e] flex flex-col p-4 gap-3">
          <div className="h-8 w-28 bg-white/10 rounded animate-pulse mb-4" />
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="h-7 bg-white/5 rounded animate-pulse"
              style={{ width: `${70 + Math.random() * 30}%` }}
            />
          ))}
        </div>
        {/* Skeleton content */}
        <div className="flex-1 p-8 space-y-6">
          <div className="h-8 w-48 bg-slate-200 rounded animate-pulse" />
          <div className="grid grid-cols-4 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-28 bg-white rounded-xl shadow-sm border border-slate-100 animate-pulse"
              />
            ))}
          </div>
          <div className="h-64 bg-white rounded-xl shadow-sm border border-slate-100 animate-pulse" />
          <p className="text-center text-xs text-slate-400 animate-pulse">Loading AdminOS…</p>
        </div>
      </div>
    );
  if (error)
    return (
      <div className="flex h-screen items-center justify-center bg-[#f8fafc] text-red-600 font-bold">
        {error}
      </div>
    );

  return (
    <div className="db">
      {/* Sidebar */}
      <div className="sidebar">
        <div className="logo">
          Admin<span>OS</span>
        </div>

        <Link href="/" className="home-link">
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <polyline points="9 22 9 12 15 12 15 22" />
          </svg>
          Back to Shop
        </Link>

        <div className="nav-section">Main</div>
        <NavItem
          active={activeTab === 'overview'}
          onClick={() => setActiveTab('overview')}
          label="Overview"
          icon={<OverviewIcon />}
        />
        <NavItem
          active={activeTab === 'sellers'}
          onClick={() => setActiveTab('sellers')}
          label="Sellers"
          icon={<SellersIcon />}
        />
        <NavItem
          active={activeTab === 'users'}
          onClick={() => setActiveTab('users')}
          label="Users"
          icon={<UsersIcon />}
        />
        <NavItem
          active={activeTab === 'products'}
          onClick={() => setActiveTab('products')}
          label="Products"
          icon={<ProductsIcon />}
        />
        <NavItem
          active={activeTab === 'orders'}
          onClick={() => setActiveTab('orders')}
          label="Orders"
          icon={<OrdersIcon />}
        />

        <div className="nav-section">Finance</div>
        <NavItem
          active={activeTab === 'payouts'}
          onClick={() => setActiveTab('payouts')}
          label="Payouts"
          icon={<PayoutsIcon />}
        />
        <NavItem
          active={activeTab === 'analytics'}
          onClick={() => setActiveTab('analytics')}
          label="Analytics"
          icon={<AnalyticsIcon />}
        />

        {!isCoAdmin && (
          <>
            <div className="nav-section">Content</div>
            <NavItem
              active={activeTab === 'banners'}
              onClick={() => setActiveTab('banners')}
              label="Banners"
              icon={<BannerIcon />}
            />
            <NavItem
              active={activeTab === 'pages'}
              onClick={() => setActiveTab('pages')}
              label="Pages"
              icon={<DocIcon />}
            />
            <NavItem
              active={activeTab === 'reviews'}
              onClick={() => setActiveTab('reviews')}
              label="Reviews & Q&A"
              icon={<ReviewIcon />}
            />
            <NavItem
              active={activeTab === 'marketing'}
              onClick={() => setActiveTab('marketing')}
              label="Marketing"
              icon={<MarketingIcon />}
            />
            <NavItem
              active={activeTab === 'support'}
              onClick={() => setActiveTab('support')}
              label="Support"
              icon={<SupportIcon />}
            />

            <div className="nav-section">System</div>
            <NavItem
              active={activeTab === 'taxonomy'}
              onClick={() => setActiveTab('taxonomy')}
              label="Taxonomy"
              icon={<ModerationIcon />}
            />
            <NavItem
              active={activeTab === 'affiliate'}
              onClick={() => setActiveTab('affiliate')}
              label="Affiliate"
              icon={<AffiliateIcon />}
            />
            <NavItem
              active={activeTab === 'plugins'}
              onClick={() => setActiveTab('plugins')}
              label="Plugins"
              icon={<PluginIcon />}
            />
            <NavItem
              active={activeTab === 'webhooks'}
              onClick={() => setActiveTab('webhooks')}
              label="Webhooks"
              icon={<WebhooksIcon />}
            />
            <NavItem
              active={activeTab === 'jobs'}
              onClick={() => setActiveTab('jobs')}
              label="Jobs"
              icon={<JobsIcon />}
            />
            <NavItem
              active={activeTab === 'flags'}
              onClick={() => setActiveTab('flags')}
              label="Feature Flags"
              icon={<FlagsIcon />}
            />
            <NavItem
              active={activeTab === 'health'}
              onClick={() => setActiveTab('health')}
              label="System Health"
              icon={<HealthIcon />}
            />

            <NavItem
              active={activeTab === 'shipping'}
              onClick={() => setActiveTab('shipping')}
              label="Shipping"
              icon={<TruckIcon />}
            />
            <NavItem
              active={activeTab === 'maintenance'}
              onClick={() => setActiveTab('maintenance')}
              label="Maintenance"
              icon={<WrenchIcon />}
            />
            <NavItem
              active={activeTab === 'tracker'}
              onClick={() => setActiveTab('tracker')}
              label="Site Tracker"
              icon={<TrackerIcon />}
            />
            <NavItem
              active={activeTab === 'whatsapp'}
              onClick={() => setActiveTab('whatsapp')}
              label="WhatsApp Bot"
              icon={<WhatsAppIcon />}
            />
            <NavItem
              active={activeTab === 'waha'}
              onClick={() => setActiveTab('waha')}
              label="WhatsApp Gateway"
              icon={<WhatsAppIcon />}
            />
            <NavItem
              active={activeTab === 'mobile'}
              onClick={() => setActiveTab('mobile')}
              label="Mobile app"
              icon={<PhoneIcon />}
            />
            <NavItem
              active={activeTab === 'settings'}
              onClick={() => setActiveTab('settings')}
              label="Settings"
              icon={<SettingsIcon />}
            />
          </>
        )}

        <div className="mt-auto px-4 pb-4 flex flex-col gap-2">
          {!isCoAdmin && process.env.NODE_ENV === 'development' && (
            <button onClick={handleSeed} disabled={seedLoading} className="seed-btn">
              {seedLoading ? 'Seeding...' : 'Seed Data'}
            </button>
          )}
          <div className="user-label flex items-center justify-between gap-1">
            <span className="truncate">{data?.user?.email}</span>
            {isCoAdmin && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold tracking-wider shrink-0">
                CO-ADMIN
              </span>
            )}
          </div>
          <button
            onClick={() => (window.location.href = '/api/auth/signout')}
            className="flex items-center gap-2 text-xs font-semibold text-red-300 hover:text-white bg-red-500/10 hover:bg-red-500/30 px-3 py-2 rounded-xl transition-all w-full cursor-pointer border border-red-500/20"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="main">
        <div className="topbar">
          <div className="page-title">{TITLES[activeTab] || 'Dashboard'}</div>
          <div className="top-actions">
            <div className="applications-badge">
              <div className="alert-dot"></div>
              {(data?.pendingSellers?.length || 0) + (data?.pendingBrands?.length || 0)} pending
            </div>
            <div onClick={refreshData} className="refresh-btn">
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                className={loading ? 'animate-spin' : ''}
              >
                <path
                  d="M8 1.5A4.5 4.5 0 003.5 6c0 1.5-.5 3-1.5 4h12c-1-1-1.5-2.5-1.5-4A4.5 4.5 0 008 1.5z"
                  fill="#534AB7"
                  opacity=".8"
                />
                <path
                  d="M6.5 13.5a1.5 1.5 0 003 0"
                  stroke="#534AB7"
                  strokeWidth="1.2"
                  fill="none"
                />
              </svg>
            </div>
          </div>
        </div>

        <div className="tab-content animate-fadeIn">
          {activeTab === 'overview' && data && (
            <OverviewTab
              data={data}
              handleStatusUpdate={handleStatusUpdate}
              handleBrandStatusUpdate={handleBrandStatusUpdate}
              actionLoading={actionLoading}
              onSelectSeller={setSelectedSeller}
              onSelectBrand={setSelectedBrand}
            />
          )}
          {activeTab === 'sellers' && data && (
            <SellersTab
              data={data}
              handleStatusUpdate={handleStatusUpdate}
              handleBrandStatusUpdate={handleBrandStatusUpdate}
              onDeleteSeller={handleDeleteSeller}
              actionLoading={actionLoading}
              onSelectSeller={setSelectedSeller}
              onSelectBrand={setSelectedBrand}
            />
          )}
          {activeTab === 'users' && data && (
            <UsersTab
              data={data}
              onDelete={handleDeleteUser}
              onEdit={handleEditClick}
              onCreateClick={() => setShowCreateUser(true)}
              isCoAdmin={isCoAdmin}
            />
          )}
          {activeTab === 'products' && data && (
            <>
              <WebsiteImportPanel />
              <ProductsTab data={data} onChanged={refreshData} />
            </>
          )}
          {activeTab === 'orders' && data && <OrdersTab data={data} onRefresh={refreshData} />}
          {activeTab === 'payouts' && data && <PayoutsTab data={data} />}
          {activeTab === 'analytics' && data && <AnalyticsTab data={data} />}
          {!isCoAdmin && activeTab === 'taxonomy' && data && (
            <TaxonomyTab
              data={data}
              onTypeChange={setTaxType}
              currentType={taxType}
              onNameChange={setTaxName}
              nameValue={taxName}
              onCreate={handleCreateTaxonomy}
              onDelete={handleDeleteTaxonomy}
            />
          )}
          {!isCoAdmin && activeTab === 'settings' && <NewSettingsTab />}
          {!isCoAdmin && activeTab === 'plugins' && <PluginsTab />}
          {!isCoAdmin && activeTab === 'webhooks' && <WebhooksTab />}
          {!isCoAdmin && activeTab === 'jobs' && <JobsTab />}
          {!isCoAdmin && activeTab === 'flags' && <FeatureFlagsTab />}
          {!isCoAdmin && activeTab === 'health' && <HealthTab />}
          {!isCoAdmin && activeTab === 'banners' && <BannersTab />}
          {!isCoAdmin && activeTab === 'pages' && <PagesTab />}
          {!isCoAdmin && activeTab === 'reviews' && <ReviewsTab />}
          {!isCoAdmin && activeTab === 'marketing' && (
            <>
              <LeadsBank />
              <MarketingTab />
            </>
          )}
          {!isCoAdmin && activeTab === 'support' && <SupportTab />}
          {!isCoAdmin && activeTab === 'shipping' && <ShippingTab />}
          {!isCoAdmin && activeTab === 'maintenance' && <MaintenanceTab />}
          {!isCoAdmin && activeTab === 'tracker' && <TrackerTab />}
          {!isCoAdmin && activeTab === 'affiliate' && <AffiliateTab />}
          {!isCoAdmin && activeTab === 'whatsapp' && <WhatsAppTab />}
          {!isCoAdmin && activeTab === 'waha' && <WahaGatewayTab />}
          {!isCoAdmin && activeTab === 'mobile' && (
            <MobileAppTab onOpenSettings={() => setActiveTab('settings')} />
          )}
        </div>
      </div>

      {/* Create User Modal */}
      {showCreateUser && (
        <CreateUserModal
          form={createUserForm}
          onChange={(f: typeof createUserForm) => setCreateUserForm(f)}
          onSubmit={handleCreateUser}
          onClose={() => {
            setShowCreateUser(false);
            setCreateUserError(null);
          }}
          loading={createUserLoading}
          error={createUserError}
          isCoAdmin={isCoAdmin}
        />
      )}

      {/* Edit User Modal */}
      {showEditUser && (
        <EditUserModal
          form={editUserForm}
          onChange={(f: typeof editUserForm) => setEditUserForm(f)}
          onSubmit={handleUpdateUser}
          onClose={() => {
            setShowEditUser(false);
            setEditUserError(null);
          }}
          loading={editUserLoading}
          error={editUserError}
          isCoAdmin={isCoAdmin}
        />
      )}

      {/* Seller Application & Profile Details Modal */}
      {selectedSeller && (
        <SellerDetailsModal
          seller={selectedSeller}
          allOrders={data?.orders || []}
          onClose={() => setSelectedSeller(null)}
          handleStatusUpdate={handleStatusUpdate}
          handleBrandStatusUpdate={handleBrandStatusUpdate}
          onSelectBrand={b => {
            setSelectedSeller(null);
            setSelectedBrand(b);
          }}
          onDeleteSeller={handleDeleteSeller}
          actionLoading={actionLoading}
        />
      )}

      {/* Brand Application & Profile Details Modal */}
      {selectedBrand && (
        <BrandDetailsModal
          brand={selectedBrand}
          allOrders={data?.orders || []}
          onClose={() => setSelectedBrand(null)}
          handleBrandStatusUpdate={handleBrandStatusUpdate}
          onSelectSeller={s => {
            setSelectedBrand(null);
            setSelectedSeller(s);
          }}
          actionLoading={actionLoading}
        />
      )}

      <style jsx global>{`
        :root {
          --color-primary: #534AB7;
          --color-background-primary: #ffffff;
          --color-background-secondary: #f8fafc;
          --color-text-primary: #1e293b;
          --color-text-secondary: #64748b;
          --color-border-tertiary: rgba(0,0,0,0.06);
        }
        *{box-sizing:border-box;margin:0;padding:0}
        /* Whole admin dashboard scrolls naturally; sidebar stays in view via
           position: sticky so the nav stays accessible while you scroll. The
           layout is intentionally compact so a typical 13"/14" laptop
           (~1280-1440px wide, 720-900px tall) shows full content without
           feeling cramped. */
        .db{display:flex;height:100dvh;overflow:hidden;background:var(--color-background-secondary);font-family: 'Inter', sans-serif;}
        .sidebar{width:180px;min-width:180px;background:#1a1a2e;padding:14px 0;display:flex;flex-direction:column;flex-shrink:0;height:100%;overflow-y:auto}
        /* Laptops in the 1280-1440px range get a slightly tighter sidebar +
           main padding so the 4-column stats grid never wraps. */
        @media (min-width: 901px) and (max-width: 1440px){
          .sidebar{width:168px;min-width:168px}
          .main{padding:14px 16px 60px !important}
          .stats{gap:8px !important}
          .stat{padding:10px !important}
          .stat-val{font-size:18px !important}
        }
        @media (max-width: 900px){
          .db{flex-direction:column;height:auto;overflow:visible}
          .sidebar{width:100%;min-width:0;height:auto;flex-direction:row;flex-wrap:wrap;padding:8px;gap:4px;overflow-x:auto;overflow-y:visible}
          .sidebar .nav-section{display:none}
          .sidebar .nav-item{padding:6px 10px !important;font-size:11px !important}
          .main{height:auto;overflow-y:visible;padding:14px !important}
          .stats{grid-template-columns:repeat(2,1fr) !important}
        }
        .logo{padding:0 14px 18px;font-size:14px;font-weight:500;color:#fff}
        .logo span{color:#7F77DD}
        .nav-section{font-size:10px;font-weight:500;color:#444;letter-spacing:.08em;padding:10px 14px 4px;text-transform:uppercase}
        .nav-item{display:flex;align-items:center;gap:8px;padding:7px 14px;cursor:pointer;font-size:12px;color:#888;transition:all .12s}
        .nav-item:hover{background:rgba(255,255,255,.05);color:#ccc}
        .nav-item.active{background:rgba(127,119,221,.15);color:#AFA9EC}
        .nav-icon{width:14px;height:14px;flex-shrink:0}
        .main{flex:1;min-width:0;padding:16px 18px;padding-bottom:60px;background:var(--color-background-secondary);height:100%;overflow-y:auto}
        .topbar{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}
        .page-title{font-size:16px;font-weight:500;color:var(--color-text-primary)}
        .seed-btn { text-[10px]; text-white/40; hover:text-white; bg:white/5; py:1.5; rounded:4px; transition:all 0.2s; border:none; cursor:pointer; }
        .user-label { font-size: 10px; color: #888; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .signout-btn { text-align: left; font-size: 10px; color: rgba(239,68,68,0.6); background: none; border: none; cursor: pointer; }
        .applications-badge { display:flex;align-items:center;gap:5px;font-size:12px;color:var(--color-text-secondary); }
        .alert-dot { width:8px;height:8px;border-radius:50%;background:#E24B4A;flex-shrink:0; }
        .refresh-btn { width:34px;height:34px;borderRadius:6px;background:#EEEDFE;display:flex;align-items:center;justify-content:center;cursor:pointer; }
        .stats{display:grid;grid-template-columns:repeat(4,1fr);gap:9px;margin-bottom:14px}
        .stat{background:var(--color-background-primary);border-radius:8px;padding:12px;border:1px solid var(--color-border-tertiary)}
        .stat-label{font-size:10px;color:var(--color-text-secondary);margin-bottom:5px;text-transform:uppercase;letter-spacing:.04em}
        .stat-val{font-size:20px;font-weight:500;color:var(--color-text-primary);line-height:1}
        .stat-sub{font-size:11px;margin-top:4px}
        .up{color:#27500A}.down{color:#791F1F}
        .card{background:var(--color-background-primary);border-radius:12px;border:1px solid var(--color-border-tertiary);padding:14px;margin-bottom:11px}
        .card-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:11px}
        .card-title{font-size:13px;font-weight:500;color:var(--color-text-primary)}
        .grid2{display:grid;grid-template-columns:1fr 1fr;gap:11px;margin-bottom:11px}
        .badge{font-size:10px;font-weight:500;padding:2px 7px;border-radius:20px;flex-shrink:0}
        .b-pending{background:#FAEEDA;color:#633806}
        .b-active{background:#E1F5EE;color:#085041}
        .b-banned{background:#FCEBEB;color:#791F1F}
        .b-new{background:#EEEDFE;color:#3C3489}
        .b-coadmin{background:#E0F2FE;color:#0369A1;border:1px solid #BAE6FD}
        .action-btn{font-size:11px;padding:3px 9px;border-radius:4px;cursor:pointer;border:1px solid #e2e8f0;background:transparent;color:var(--color-text-secondary);transition:all .15s}
        .action-btn:hover{background:var(--color-background-secondary);border-color:var(--color-text-primary)}
        .row-item{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--color-border-tertiary)}
        .row-item:last-child{border-bottom:none}
        .avatar-sm{width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:500;flex-shrink:0}
        .tab-content { width: 100%; max-width: 100%; }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fadeIn { animation: fadeIn 0.3s ease-out; width: 100%; }
        .input-tax { width:100%; border:1px solid #e2e8f0; padding:8px 12px; border-radius:6px; font-size:12px; outline:none; }
        .input-tax:focus { border-color: var(--color-primary); }
        .modal-overlay { position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.55);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px; }
        .modal-box { background:#fff;width:100%;max-width:480px;padding:28px;border-radius:16px;box-shadow:0 25px 60px rgba(0,0,0,0.2); }
        .modal-title { font-size:16px;font-weight:600;color:#1e293b;margin-bottom:20px; }
        .form-group { margin-bottom:14px; }
        .form-label { display:block;font-size:10px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px; }
        .form-input { width:100%;border:1px solid #e2e8f0;padding:9px 12px;border-radius:8px;font-size:13px;outline:none;background:#fff;color:#1e293b; }
        .form-input:focus { border-color:#534AB7;box-shadow:0 0 0 3px rgba(83,74,183,0.1); }
        .role-select { appearance:none;cursor:pointer; }
        .btn-primary { width:100%;padding:11px;background:#534AB7;color:#fff;font-size:13px;font-weight:600;border:none;border-radius:8px;cursor:pointer;transition:opacity .15s; }
        .btn-primary:hover { opacity:.9; }
        .btn-primary:disabled { opacity:.5;cursor:not-allowed; }
        .btn-ghost { background:none;border:none;padding:11px;font-size:13px;color:#64748b;cursor:pointer;width:100%; }
        .error-banner { background:#FEF2F2;border:1px solid #FCA5A5;color:#B91C1C;font-size:12px;padding:10px 14px;border-radius:8px;margin-bottom:14px; }
        .del-btn { font-size:10px;color:#E24B4A;background:none;border:none;cursor:pointer;padding:3px 8px;border-radius:4px; }
        .del-btn:hover { background:#FEF2F2; }
      `}</style>
    </div>
  );
}

const TITLES: Record<string, string> = {
  overview: 'Platform overview',
  sellers: 'Seller management',
  users: 'User registry',
  products: 'Product catalog',
  orders: 'Order oversight',
  payouts: 'Financial settlements',
  analytics: 'Revenue analytics',
  pages: 'Pages CMS',
  reviews: 'Reviews & Q&A moderation',
  marketing: 'Marketing & campaigns',
  support: 'Customer support inbox',
  taxonomy: 'Classification systems',
  affiliate: 'Affiliate program',
  plugins: 'Plugins & integrations',
  webhooks: 'Webhook delivery logs',
  jobs: 'Background queue & jobs',
  flags: 'Feature flags manager',
  health: 'System performance & health',
  shipping: 'Governorate shipping rates',
  maintenance: 'Maintenance & system',
  tracker: 'Developer metrics & tracker',
  settings: 'System configuration',
  whatsapp: 'WhatsApp confirmation bot',
  waha: 'WhatsApp & SMS OTP gateway',
  mobile: 'Mobile app control',
};

// ─── AffiliateIcon ────────────────────────────────────────────────────────────
function AffiliateIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M6 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2" />
      <path d="M18 8h4M20 6v4" />
    </svg>
  );
}

// ─── AffiliateTab ─────────────────────────────────────────────────────────────
type AdminAff = {
  id: string;
  promoCode: string;
  status: string;
  tier: string;
  totalConversions: number;
  // Real-time count from PromoCodeUsage relation (source of truth).
  promoUsageCount: number;
  totalEarnedEgp: number;
  pendingEarningsEgp: number;
  customCommissionPct: number | null;
  customDiscountPct: number | null;
  adminNote: string | null;
  platform: string | null;
  platformFollowers: number | null;
  categoryFocus: string | null;
  applicationNote: string | null;
  payoutMethod: string | null;
  approvedAt: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string; avatarUrl: string | null };
};
type AdminPayout = {
  id: string;
  affiliateName: string;
  affiliateEmail: string;
  promoCode: string;
  amountEgp: number;
  method: string;
  payoutDetails: string;
  status: string;
  adminNote: string | null;
  createdAt: string;
  processedAt: string | null;
};
type AffStats = {
  totalActive: number;
  totalPending: number;
  commissionsPaidEgp: number;
  revenueFromRefsEgp: number;
  totalConversions: number;
};
type GlobalSettings = {
  defaultDiscountPct: number;
  maxDiscountPct: number;
  referrerBonusEgp: number;
  joinerBonusEgp: number;
  bonusExpiryDays: number;
  bonusesEnabled: boolean;
  programEnabled: boolean;
};
type TierCfg = {
  id: string;
  tier: string;
  name: string;
  minConversions: number;
  commissionPct: number;
  isActive: boolean;
};

function AffiliateTab() {
  const [panel, setPanel] = React.useState<'settings' | 'affiliates' | 'pending' | 'payouts'>(
    'settings'
  );
  const [affiliates, setAffiliates] = React.useState<AdminAff[]>([]);
  const [payouts, setPayouts] = React.useState<AdminPayout[]>([]);
  const [stats, setStats] = React.useState<AffStats | null>(null);
  const [settings, setSettings] = React.useState<GlobalSettings | null>(null);
  const [tiers, setTiers] = React.useState<TierCfg[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [editId, setEditId] = React.useState<string | null>(null);
  const [editForm, setEditForm] = React.useState<{
    status: string;
    customCommissionPct: string;
    customDiscountPct: string;
    adminNote: string;
    promoCode: string;
    tier: string;
    type: string;
    level: string;
  }>({
    status: '',
    customCommissionPct: '',
    customDiscountPct: '',
    adminNote: '',
    promoCode: '',
    tier: '',
    type: 'INDIVIDUAL',
    level: '1',
  });
  const [settingsForm, setSettingsForm] = React.useState<Partial<GlobalSettings>>({});
  const [savingSettings, setSavingSettings] = React.useState(false);
  const [settingsMsg, setSettingsMsg] = React.useState('');

  async function load() {
    setLoading(true);
    try {
      const [affRes, payRes, setRes] = await Promise.all([
        fetch('/api/admin/affiliate').then(r => r.json()),
        fetch('/api/admin/affiliate/payouts').then(r => r.json()),
        fetch('/api/admin/affiliate/settings').then(r => r.json()),
      ]);
      setAffiliates(affRes.affiliates ?? []);
      setStats(affRes.stats ?? null);
      setPayouts(payRes.payouts ?? []);
      setSettings(setRes.settings ?? null);
      setTiers(setRes.tiers ?? []);
    } finally {
      setLoading(false);
    }
  }

  React.useEffect(() => {
    load();
  }, []);

  async function approve(id: string) {
    await fetch(`/api/admin/affiliate/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'ACTIVE' }),
    });
    load();
  }

  async function reject(id: string) {
    await fetch(`/api/admin/affiliate/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'REJECTED' }),
    });
    load();
  }

  async function saveEdit() {
    if (!editId) return;
    await fetch(`/api/admin/affiliate/${editId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: editForm.status || undefined,
        customCommissionPct: editForm.customCommissionPct
          ? parseFloat(editForm.customCommissionPct)
          : null,
        customDiscountPct: editForm.customDiscountPct
          ? parseFloat(editForm.customDiscountPct)
          : null,
        adminNote: editForm.adminNote || undefined,
        promoCode: editForm.promoCode || undefined,
        tier: editForm.tier || undefined,
        type: editForm.type || undefined,
        level: editForm.level ? parseInt(editForm.level) : undefined,
      }),
    });
    setEditId(null);
    load();
  }

  async function markPayoutPaid(id: string) {
    await fetch(`/api/admin/affiliate/payouts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'PAID' }),
    });
    load();
  }

  async function saveSettings() {
    setSavingSettings(true);
    setSettingsMsg('');
    try {
      const payload: Record<string, unknown> = {};
      if (settingsForm.defaultDiscountPct !== undefined)
        payload.defaultDiscountPct = settingsForm.defaultDiscountPct;
      if (settingsForm.maxDiscountPct !== undefined)
        payload.maxDiscountPct = settingsForm.maxDiscountPct;
      if (settingsForm.referrerBonusEgp !== undefined)
        payload.referrerBonusEgp = settingsForm.referrerBonusEgp;
      if (settingsForm.joinerBonusEgp !== undefined)
        payload.joinerBonusEgp = settingsForm.joinerBonusEgp;
      if (settingsForm.bonusesEnabled !== undefined)
        payload.bonusesEnabled = settingsForm.bonusesEnabled;
      if (settingsForm.programEnabled !== undefined)
        payload.programEnabled = settingsForm.programEnabled;
      await fetch('/api/admin/affiliate/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      // Save tiers
      await fetch('/api/admin/affiliate/tiers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          tiers.map(t => ({
            tier: t.tier,
            name: t.name,
            minConversions: t.minConversions,
            commissionPct: t.commissionPct,
            isActive: t.isActive,
          }))
        ),
      });
      setSettingsMsg('Saved ✓');
      load();
    } finally {
      setSavingSettings(false);
    }
  }

  const pending = affiliates.filter(a => a.status === 'PENDING');
  const active = affiliates.filter(a => a.status === 'ACTIVE' || a.status === 'PAUSED');
  const filtered = active.filter(
    a =>
      !search ||
      `${a.user?.name} ${a.user?.email} ${a.promoCode}`.toLowerCase().includes(search.toLowerCase())
  );

  const tierColors: Record<string, string> = {
    STARTER: '#64748b',
    SILVER: '#94a3b8',
    GOLD: '#d97706',
    PLATINUM: '#7c3aed',
  };

  if (loading)
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
        Loading affiliate data...
      </div>
    );

  const s = settings ?? ({} as GlobalSettings);

  return (
    <div>
      {/* Stats bar */}
      <div className="stats" style={{ gridTemplateColumns: 'repeat(5,1fr)' }}>
        <div className="stat">
          <div className="stat-label">Active affiliates</div>
          <div className="stat-val">{stats?.totalActive ?? 0}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Total conversions</div>
          <div className="stat-val">{(stats?.totalConversions ?? 0).toLocaleString()}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Commissions paid</div>
          <div className="stat-val" style={{ fontSize: 16 }}>
            {(stats?.commissionsPaidEgp ?? 0).toLocaleString()} EGP
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Revenue from refs</div>
          <div className="stat-val" style={{ fontSize: 16 }}>
            {(stats?.revenueFromRefsEgp ?? 0).toLocaleString()} EGP
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Pending apps</div>
          <div className="stat-val" style={{ color: pending.length ? '#d97706' : undefined }}>
            {stats?.totalPending ?? 0}
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div
        style={{
          display: 'flex',
          gap: 0,
          borderBottom: '1px solid rgba(0,0,0,0.07)',
          marginBottom: 14,
        }}
      >
        {(['settings', 'affiliates', 'pending', 'payouts'] as const).map(p => (
          <button
            key={p}
            onClick={() => setPanel(p)}
            style={{
              padding: '7px 14px',
              fontSize: 12,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: panel === p ? '#1e293b' : '#94a3b8',
              borderBottom: panel === p ? '2px solid #534AB7' : '2px solid transparent',
              fontWeight: panel === p ? 600 : 400,
            }}
          >
            {p === 'pending'
              ? `Pending (${pending.length})`
              : p.charAt(0).toUpperCase() + p.slice(1)}
          </button>
        ))}
      </div>

      {/* ── Global Settings ── */}
      {panel === 'settings' && (
        <div>
          {/* Commission tiers */}
          <div className="card">
            <div className="card-header">
              <div className="card-title">Commission tiers</div>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr 1fr 50px',
                gap: 8,
                fontSize: 11,
                color: '#94a3b8',
                padding: '0 0 6px',
                borderBottom: '1px solid rgba(0,0,0,0.06)',
                marginBottom: 8,
              }}
            >
              <span>Tier name</span>
              <span>Min conversions</span>
              <span>Commission %</span>
              <span></span>
            </div>
            {tiers.map((t, i) => (
              <div
                key={t.tier}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr 50px',
                  gap: 8,
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <input
                  value={t.name}
                  onChange={e =>
                    setTiers(ts => ts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                  }
                  style={{
                    fontSize: 12,
                    padding: '5px 8px',
                    border: '1px solid #e2e8f0',
                    borderRadius: 6,
                    outline: 'none',
                  }}
                />
                <input
                  type="number"
                  value={t.minConversions}
                  onChange={e =>
                    setTiers(ts =>
                      ts.map((x, j) =>
                        j === i ? { ...x, minConversions: parseInt(e.target.value) || 0 } : x
                      )
                    )
                  }
                  style={{
                    fontSize: 12,
                    padding: '5px 8px',
                    border: '1px solid #e2e8f0',
                    borderRadius: 6,
                    outline: 'none',
                  }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input
                    type="range"
                    min={1}
                    max={30}
                    value={t.commissionPct}
                    onChange={e =>
                      setTiers(ts =>
                        ts.map((x, j) =>
                          j === i ? { ...x, commissionPct: parseFloat(e.target.value) } : x
                        )
                      )
                    }
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 12, fontWeight: 600, minWidth: 32 }}>
                    {t.commissionPct}%
                  </span>
                </div>
                <span
                  className="badge"
                  style={{ background: '#E1F5EE', color: '#085041', fontSize: 10 }}
                >
                  {t.tier === 'PLATINUM' ? 'VIP' : 'Active'}
                </span>
              </div>
            ))}
            {tiers.length === 0 && (
              <div className="py-6 text-center text-xs text-slate-400">
                No commission tiers found. Click reload to populate default tiers.
                <button
                  onClick={load}
                  type="button"
                  className="mt-2 px-3 py-1.5 bg-blue-600 text-white rounded text-xs font-semibold block mx-auto hover:bg-blue-700 transition-colors"
                >
                  Reload Default Tiers
                </button>
              </div>
            )}
          </div>

          {/* Buyer discount + bonuses */}
          <div className="card">
            <div className="card-header">
              <div className="card-title">Buyer discount settings</div>
            </div>
            <div
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}
            >
              <div>
                <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 6px' }}>
                  Default buyer discount %
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={settingsForm.defaultDiscountPct ?? s.defaultDiscountPct ?? 15}
                    onChange={e =>
                      setSettingsForm(f => ({
                        ...f,
                        defaultDiscountPct: parseFloat(e.target.value),
                      }))
                    }
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, minWidth: 32 }}>
                    {settingsForm.defaultDiscountPct ?? s.defaultDiscountPct ?? 15}%
                  </span>
                </div>
              </div>
              <div>
                <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 6px' }}>
                  Max allowed discount %
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    value={settingsForm.maxDiscountPct ?? s.maxDiscountPct ?? 30}
                    onChange={e =>
                      setSettingsForm(f => ({ ...f, maxDiscountPct: parseFloat(e.target.value) }))
                    }
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, minWidth: 32 }}>
                    {settingsForm.maxDiscountPct ?? s.maxDiscountPct ?? 30}%
                  </span>
                </div>
              </div>
            </div>
            <p style={{ fontSize: 11, color: '#94a3b8' }}>
              Affiliates can set their own discount within the max limit.
            </p>
          </div>

          {/* Referral bonuses */}
          <div className="card">
            <div className="card-header">
              <div className="card-title">Referral signup bonuses</div>
            </div>
            <div
              style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 12 }}
            >
              <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12 }}>
                <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 6px' }}>
                  Referrer bonus (EGP)
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={5}
                    value={settingsForm.referrerBonusEgp ?? s.referrerBonusEgp ?? 50}
                    onChange={e =>
                      setSettingsForm(f => ({ ...f, referrerBonusEgp: parseFloat(e.target.value) }))
                    }
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, minWidth: 56 }}>
                    {settingsForm.referrerBonusEgp ?? s.referrerBonusEgp ?? 50} EGP
                  </span>
                </div>
              </div>
              <div style={{ background: '#f8fafc', borderRadius: 8, padding: 12 }}>
                <p style={{ fontSize: 11, color: '#94a3b8', margin: '0 0 6px' }}>
                  New joiner bonus (EGP)
                </p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={5}
                    value={settingsForm.joinerBonusEgp ?? s.joinerBonusEgp ?? 30}
                    onChange={e =>
                      setSettingsForm(f => ({ ...f, joinerBonusEgp: parseFloat(e.target.value) }))
                    }
                    style={{ flex: 1 }}
                  />
                  <span style={{ fontSize: 13, fontWeight: 600, minWidth: 56 }}>
                    {settingsForm.joinerBonusEgp ?? s.joinerBonusEgp ?? 30} EGP
                  </span>
                </div>
              </div>
            </div>
            <p style={{ fontSize: 11, color: '#94a3b8', marginBottom: 8 }}>
              Bonus credited as store credit, redeemable after new joiner places first order.
            </p>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={settingsForm.bonusesEnabled ?? s.bonusesEnabled ?? true}
                onChange={e => setSettingsForm(f => ({ ...f, bonusesEnabled: e.target.checked }))}
              />
              Referral bonuses enabled
            </label>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              onClick={saveSettings}
              disabled={savingSettings}
              style={{
                padding: '8px 20px',
                background: '#534AB7',
                color: '#fff',
                border: 'none',
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {savingSettings ? 'Saving...' : 'Save all settings'}
            </button>
            {settingsMsg && (
              <span style={{ fontSize: 12, color: '#085041', fontWeight: 600 }}>{settingsMsg}</span>
            )}
          </div>
        </div>
      )}

      {/* ── All Affiliates ── */}
      {panel === 'affiliates' && (
        <div>
          <input
            placeholder="Search by name, email or code..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              width: '100%',
              border: '1px solid #e2e8f0',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 12,
              marginBottom: 12,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '28px 1fr 80px 70px 70px 90px 70px',
                gap: 8,
                padding: '8px 14px',
                fontSize: 11,
                color: '#94a3b8',
                borderBottom: '1px solid rgba(0,0,0,0.06)',
                fontWeight: 600,
              }}
            >
              <span></span>
              <span>Affiliate</span>
              <span>Code</span>
              <span>Tier</span>
              <span>Conv.</span>
              <span>Earned</span>
              <span>Action</span>
            </div>
            {filtered.map(a => (
              <div
                key={a.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '28px 1fr 80px 70px 70px 90px 70px',
                  gap: 8,
                  padding: '8px 14px',
                  borderBottom: '1px solid rgba(0,0,0,0.05)',
                  alignItems: 'center',
                  fontSize: 12,
                }}
              >
                <div
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: '#EEEDFE',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 9,
                    fontWeight: 600,
                    color: '#534AB7',
                    flexShrink: 0,
                  }}
                >
                  {(a.user?.name ?? 'U').slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <div style={{ fontWeight: 500, fontSize: 12 }}>{a.user?.name}</div>
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>{a.user?.email}</div>
                  <div
                    style={{
                      fontSize: 9,
                      color: '#6366f1',
                      fontWeight: 700,
                      marginTop: 2,
                      display: 'flex',
                      gap: 4,
                    }}
                  >
                    <span>{(a as any).type || 'INDIVIDUAL'}</span>
                    <span>·</span>
                    <span>Level {(a as any).level || 1}</span>
                  </div>
                </div>
                <span style={{ fontFamily: 'monospace', fontWeight: 600, fontSize: 11 }}>
                  {a.promoCode}
                </span>
                <span
                  style={{
                    fontSize: 10,
                    padding: '2px 6px',
                    borderRadius: 10,
                    background: '#f1f5f9',
                    color: tierColors[a.tier] ?? '#1e293b',
                    fontWeight: 600,
                  }}
                >
                  {a.tier}
                </span>
                <span
                  style={{ fontWeight: 500 }}
                  title={`Stored count: ${a.totalConversions} | DB count: ${a.promoUsageCount}`}
                >
                  {a.promoUsageCount}
                </span>
                <span style={{ color: '#085041', fontWeight: 600 }}>
                  {a.totalEarnedEgp.toLocaleString()} EGP
                </span>
                <button
                  onClick={() => {
                    setEditId(a.id);
                    setEditForm({
                      status: a.status,
                      customCommissionPct: a.customCommissionPct?.toString() ?? '',
                      customDiscountPct: a.customDiscountPct?.toString() ?? '',
                      adminNote: a.adminNote ?? '',
                      promoCode: a.promoCode,
                      tier: a.tier,
                      type: (a as any).type || 'INDIVIDUAL',
                      level: (a as any).level?.toString() || '1',
                    });
                  }}
                  className="action-btn"
                >
                  Edit
                </button>
              </div>
            ))}
            {filtered.length === 0 && (
              <div style={{ padding: '24px', textAlign: 'center', fontSize: 12, color: '#94a3b8' }}>
                No affiliates found.
              </div>
            )}
          </div>

          {/* Edit panel */}
          {editId && (
            <div className="card" style={{ marginTop: 12 }}>
              <div className="card-header">
                <div className="card-title">Edit affiliate</div>
                <button
                  onClick={() => setEditId(null)}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 18,
                    color: '#94a3b8',
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Custom commission % (overrides tier)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="range"
                      min={1}
                      max={30}
                      value={parseFloat(editForm.customCommissionPct) || 8}
                      onChange={e =>
                        setEditForm(f => ({ ...f, customCommissionPct: e.target.value }))
                      }
                      style={{ flex: 1 }}
                    />
                    <span style={{ fontSize: 13, fontWeight: 600, minWidth: 32 }}>
                      {editForm.customCommissionPct || 8}%
                    </span>
                  </div>
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Custom buyer discount % (overrides global)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="range"
                      min={0}
                      max={50}
                      value={parseFloat(editForm.customDiscountPct) || 15}
                      onChange={e =>
                        setEditForm(f => ({ ...f, customDiscountPct: e.target.value }))
                      }
                      style={{ flex: 1 }}
                    />
                    <span style={{ fontSize: 13, fontWeight: 600, minWidth: 32 }}>
                      {editForm.customDiscountPct || 15}%
                    </span>
                  </div>
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Override promo code
                  </label>
                  <input
                    value={editForm.promoCode}
                    onChange={e =>
                      setEditForm(f => ({
                        ...f,
                        promoCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''),
                      }))
                    }
                    style={{
                      width: '100%',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      fontFamily: 'monospace',
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Account Type
                  </label>
                  <select
                    value={editForm.type}
                    onChange={e => setEditForm(f => ({ ...f, type: e.target.value }))}
                    style={{
                      width: '100%',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      outline: 'none',
                      background: '#fff',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="INDIVIDUAL">Individual / Influencer</option>
                    <option value="AGENCY">Agency</option>
                    <option value="COMPANY">Company / Brand</option>
                    <option value="CONTENT_CREATOR">Content Creator</option>
                  </select>
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Partner Level
                  </label>
                  <select
                    value={editForm.level}
                    onChange={e => setEditForm(f => ({ ...f, level: e.target.value }))}
                    style={{
                      width: '100%',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      outline: 'none',
                      background: '#fff',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="1">Level 1</option>
                    <option value="2">Level 2</option>
                    <option value="3">Level 3</option>
                    <option value="4">Level 4</option>
                    <option value="5">Level 5</option>
                  </select>
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Status
                  </label>
                  <select
                    value={editForm.status}
                    onChange={e => setEditForm(f => ({ ...f, status: e.target.value }))}
                    style={{
                      width: '100%',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      outline: 'none',
                      background: '#fff',
                    }}
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="PAUSED">Paused</option>
                    <option value="BANNED">Banned</option>
                  </select>
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11, color: '#94a3b8', marginBottom: 4 }}
                  >
                    Admin note
                  </label>
                  <input
                    value={editForm.adminNote}
                    onChange={e => setEditForm(f => ({ ...f, adminNote: e.target.value }))}
                    placeholder="Internal note..."
                    style={{
                      width: '100%',
                      border: '1px solid #e2e8f0',
                      borderRadius: 6,
                      padding: '7px 10px',
                      fontSize: 12,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button
                  onClick={saveEdit}
                  style={{
                    padding: '7px 18px',
                    background: '#534AB7',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Save changes
                </button>
                <button
                  onClick={() => setEditId(null)}
                  style={{
                    padding: '7px 18px',
                    background: 'none',
                    border: '1px solid #e2e8f0',
                    borderRadius: 6,
                    fontSize: 12,
                    cursor: 'pointer',
                    color: '#64748b',
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Pending Applications ── */}
      {panel === 'pending' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {pending.length === 0 && (
            <div style={{ padding: 40, textAlign: 'center', fontSize: 12, color: '#94a3b8' }}>
              Queue clear. No pending applications.
            </div>
          )}
          {pending.map(a => (
            <div key={a.id} className="card" style={{ marginBottom: 0 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: '#EEEDFE',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#534AB7',
                    }}
                  >
                    {(a.user?.name ?? 'U').slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{a.user?.name}</div>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>
                      {a.user?.email} · Applied {new Date(a.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 10,
                    padding: '3px 8px',
                    borderRadius: 20,
                    background: '#FAEEDA',
                    color: '#633806',
                    fontWeight: 600,
                  }}
                >
                  Pending review
                </span>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr 1fr',
                  gap: 10,
                  marginTop: 12,
                  fontSize: 12,
                }}
              >
                <div>
                  <span style={{ color: '#94a3b8', display: 'block', marginBottom: 2 }}>
                    Requested code
                  </span>
                  <strong style={{ fontFamily: 'monospace' }}>{a.promoCode}</strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8', display: 'block', marginBottom: 2 }}>
                    Platform
                  </span>
                  <strong>
                    {a.platform ?? '-'}
                    {a.platformFollowers
                      ? ` · ${a.platformFollowers.toLocaleString()} followers`
                      : ''}
                  </strong>
                </div>
                <div>
                  <span style={{ color: '#94a3b8', display: 'block', marginBottom: 2 }}>
                    Category focus
                  </span>
                  <strong>{a.categoryFocus ?? '-'}</strong>
                </div>
              </div>
              {a.applicationNote && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '8px 10px',
                    background: '#f8fafc',
                    borderRadius: 6,
                    fontSize: 12,
                    color: '#64748b',
                  }}
                >
                  &quot;{a.applicationNote}&quot;
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button
                  onClick={() => approve(a.id)}
                  style={{
                    padding: '7px 16px',
                    background: '#1D9E75',
                    color: '#fff',
                    border: 'none',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Approve
                </button>
                <button
                  onClick={() => reject(a.id)}
                  style={{
                    padding: '7px 16px',
                    background: 'transparent',
                    border: '1px solid #E24B4A',
                    color: '#E24B4A',
                    borderRadius: 6,
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Payouts ── */}
      {panel === 'payouts' && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">Affiliate payout requests</div>
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 100px 110px 80px 100px',
              gap: 8,
              fontSize: 11,
              color: '#94a3b8',
              padding: '6px 0',
              borderBottom: '1px solid rgba(0,0,0,0.06)',
              fontWeight: 600,
            }}
          >
            <span>Affiliate</span>
            <span>Amount</span>
            <span>Method</span>
            <span>Status</span>
            <span>Action</span>
          </div>
          {payouts
            .filter(p => p.status === 'REQUESTED' || p.status === 'PROCESSING')
            .map(p => (
              <div
                key={p.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 100px 110px 80px 100px',
                  gap: 8,
                  padding: '10px 0',
                  borderBottom: '1px solid rgba(0,0,0,0.05)',
                  alignItems: 'center',
                  fontSize: 12,
                }}
              >
                <div>
                  <div style={{ fontWeight: 500 }}>{p.affiliateName}</div>
                  <div style={{ fontSize: 10, color: '#94a3b8' }}>{p.promoCode}</div>
                </div>
                <span style={{ color: '#d97706', fontWeight: 600 }}>
                  {Number(p.amountEgp).toLocaleString()} EGP
                </span>
                <span>{p.method?.replace(/_/g, ' ')}</span>
                <span className="badge b-pending">{p.status}</span>
                <button onClick={() => markPayoutPaid(p.id)} className="action-btn">
                  Mark paid
                </button>
              </div>
            ))}
          {payouts.filter(p => p.status === 'REQUESTED' || p.status === 'PROCESSING').length ===
            0 && (
            <div style={{ padding: '24px', textAlign: 'center', fontSize: 12, color: '#94a3b8' }}>
              No pending payouts.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface NavItemProps {
  active: boolean;
  onClick: () => void;
  label: string;
  icon: React.ReactNode;
}

function NavItem({ active, onClick, label, icon }: NavItemProps) {
  return (
    <div onClick={onClick} className={`nav-item ${active ? 'active' : ''}`}>
      <div className="nav-icon">{icon}</div>
      {label}
    </div>
  );
}

interface OverviewTabProps {
  data: DashboardData;
  handleStatusUpdate: (id: string, status: SellerStatus) => Promise<void>;
  handleBrandStatusUpdate?: (
    id: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  ) => Promise<void>;
  actionLoading: string | null;
  onSelectSeller?: (seller: SellerProfile) => void;
  onSelectBrand?: (brand: any) => void;
}

// ─── PendingAffiliateRows ─────────────────────────────────────────────────────
// Affiliate applications waiting for approval, shown in the Overview queue
// next to sellers. Same PATCH the Affiliate tab uses (sets role, emails them).
function PendingAffiliateRows({ hasOtherItems }: { hasOtherItems: boolean }) {
  const [pending, setPending] = React.useState<AdminAff[]>([]);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    fetch('/api/admin/affiliate')
      .then(r => r.json())
      .then(d =>
        setPending(((d.affiliates ?? []) as AdminAff[]).filter(a => a.status === 'PENDING'))
      )
      .catch(() => {});
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  async function decide(id: string, status: 'ACTIVE' | 'REJECTED') {
    setBusy(id);
    try {
      await fetch(`/api/admin/affiliate/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      load();
    } finally {
      setBusy(null);
    }
  }

  if (!pending.length && !hasOtherItems) {
    return <div className="py-10 text-center text-xs text-slate-400">Queue clear.</div>;
  }

  return (
    <>
      {pending.map(a => (
        <div key={a.id} className="row-item">
          <div style={{ flex: 1 }}>
            <div
              style={{ fontSize: '12px', fontWeight: 600, color: '#1e293b' }}
              className="flex items-center gap-1.5"
            >
              <span>{a.user?.name || a.user?.email}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700">
                Affiliate
              </span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b' }}>
              {a.user?.email}
              {a.platform ? ` • ${a.platform}` : ''}
              {a.platformFollowers ? ` (${a.platformFollowers.toLocaleString()} followers)` : ''}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '5px' }}>
            <button
              disabled={busy === a.id}
              onClick={() => decide(a.id, 'ACTIVE')}
              className="action-btn"
              style={{ borderColor: '#0F6E56', color: '#085041' }}
            >
              Approve
            </button>
            <button
              disabled={busy === a.id}
              onClick={() => decide(a.id, 'REJECTED')}
              className="action-btn"
              style={{ borderColor: '#A32D2D', color: '#791F1F' }}
            >
              Reject
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

function OverviewTab({
  data,
  handleStatusUpdate,
  handleBrandStatusUpdate,
  actionLoading,
  onSelectSeller,
  onSelectBrand,
}: OverviewTabProps) {
  const stats = (data?.stats as any) || {};
  const gmvChangePct = typeof stats.gmvChangePct === 'number' ? stats.gmvChangePct : 0;

  const dailyData = stats.dailyAnalytics || [];

  const topSellers = stats.topSellingProducts || [];
  const trafficSources = stats.trafficSources || [];
  const topCountries = stats.topCountries || [];

  return (
    <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* ── 5 Top Summary KPI Cards Row ─────────────────────────────── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '16px',
          width: '100%',
        }}
      >
        {/* Total Sales */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Sales
            </span>
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold text-sm">
              🛍️
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-slate-900">
              {(stats.revenue || 0).toLocaleString()}{' '}
              <span className="text-xs font-semibold text-slate-400">EGP</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-1">
              {gmvChangePct >= 0 ? `+${gmvChangePct}%` : `${gmvChangePct}%`} vs last month
            </span>
          </div>
        </div>

        {/* Total Orders */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Orders
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold text-sm">
              📦
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-slate-900">
              {(stats.totalOrders || 0).toLocaleString()}
            </div>
            <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-1">
              All time completed orders
            </span>
          </div>
        </div>

        {/* Total Customers */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Customers
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold text-sm">
              👥
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-slate-900">
              {(stats.totalUsers || 0).toLocaleString()}
            </div>
            <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-1">
              +{stats.todayUsersCount || 0} today
            </span>
          </div>
        </div>

        {/* Average Order Value */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Avg Order Value
            </span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-sm">
              💳
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-slate-900">
              {(stats.avgOrderValue || 0).toLocaleString()}{' '}
              <span className="text-xs font-semibold text-slate-400">EGP</span>
            </div>
            <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-1">
              Average per purchase
            </span>
          </div>
        </div>

        {/* Total Site Visits */}
        <div className="bg-white p-4 rounded-2xl border border-slate-100 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Total Visits
            </span>
            <div className="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold text-sm">
              👁️
            </div>
          </div>
          <div className="mt-3">
            <div className="text-xl font-black text-slate-900">
              {(stats.totalVisits || 0).toLocaleString()}
            </div>
            <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full inline-block mt-1">
              Real-time sessions
            </span>
          </div>
        </div>
      </div>

      {/* ── Main Dual Section: Sales Chart + Recent Orders ─────────────── */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', width: '100%' }}>
        {/* Sales & Orders Analytics Chart */}
        <div
          className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm"
          style={{ flex: '2 1 500px', minWidth: '300px' }}
        >
          <div className="flex justify-between items-center mb-6">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">
                Sales & Orders Performance
              </h3>
              <p className="text-xs text-slate-400 font-medium">
                Daily revenue vs total order volume breakdown
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs font-bold">
              <span className="flex items-center gap-1.5 text-purple-600">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-600 inline-block" /> Sales (EGP)
              </span>
              <span className="flex items-center gap-1.5 text-slate-400">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-300 inline-block" /> Orders
              </span>
            </div>
          </div>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
                  </linearGradient>
                  <linearGradient id="colorOrders" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#cbd5e1" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#cbd5e1" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis
                  dataKey="date"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#94a3b8', fontSize: 11 }}
                />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#1e293b',
                    borderRadius: '12px',
                    border: 'none',
                    color: '#fff',
                    fontSize: '12px',
                    fontWeight: 'bold',
                  }}
                  formatter={(value: any, name: any) => [
                    name === 'sales' ? `${Number(value).toLocaleString()} EGP` : `${value} orders`,
                    name === 'sales' ? 'Sales' : 'Orders',
                  ]}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#8b5cf6"
                  strokeWidth={3}
                  fillOpacity={1}
                  fill="url(#colorSales)"
                />
                <Area
                  type="monotone"
                  dataKey="orders"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#colorOrders)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Orders List */}
        <div
          className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm flex flex-col justify-between"
          style={{ flex: '1 1 300px', minWidth: '280px' }}
        >
          <div>
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-extrabold text-slate-900 text-base">Latest Orders</h3>
              <span className="text-xs font-bold text-purple-600 cursor-pointer hover:underline">
                View All
              </span>
            </div>
            <div className="space-y-3">
              {(data?.orders || []).slice(0, 5).map((ord: any, idx: number) => (
                <div
                  key={ord.id || idx}
                  className="flex justify-between items-center p-2.5 rounded-xl hover:bg-slate-50 transition-colors border border-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center font-extrabold text-slate-700 text-xs">
                      {ord.user?.name ? ord.user.name[0].toUpperCase() : '👤'}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-800">
                        {ord.user?.name || ord.guestEmail || 'Customer'}
                      </p>
                      <span className="text-[10px] text-slate-400 font-mono">
                        #{ord.id ? ord.id.substring(0, 8).toUpperCase() : `125${8 - idx}`}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-black text-slate-900">
                      {(ord.totalAmount || 240).toLocaleString()} EGP
                    </p>
                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 inline-block mt-0.5">
                      {ord.status || 'CONFIRMED'}
                    </span>
                  </div>
                </div>
              ))}
              {!data?.orders?.length && (
                <div className="py-8 text-center text-xs text-slate-400 font-medium">
                  No recent orders yet.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── 3-Column Section: Top Sellers + Traffic Sources + Top Countries ── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
          gap: '24px',
          width: '100%',
        }}
      >
        {/* Top Selling Products */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-extrabold text-slate-900 text-base">Top Selling Products</h3>
            <span className="text-xs font-bold text-purple-600 cursor-pointer hover:underline">
              View All
            </span>
          </div>
          <div className="space-y-4">
            {topSellers.map((item: any, idx: number) => (
              <div key={item.id} className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-purple-50 text-purple-700 font-black text-xs flex items-center justify-center flex-shrink-0">
                  {idx + 1}
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={item.image}
                  alt={item.title}
                  className="w-12 h-12 rounded-xl object-cover border border-slate-100 flex-shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-slate-800 truncate">{item.title}</p>
                  <p className="text-[11px] text-slate-400 font-medium">{item.sold} units sold</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Traffic Sources */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
          <h3 className="font-extrabold text-slate-900 text-base mb-4">Traffic Sources</h3>
          <div className="space-y-3">
            {trafficSources.map((item: any) => (
              <div key={item.name} className="space-y-1">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: item.color }}
                    />
                    {item.name}
                  </span>
                  <span>{item.percentage}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-2 rounded-full transition-all duration-500"
                    style={{ width: `${item.percentage}%`, backgroundColor: item.color }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Top Demographics / Countries */}
        <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
          <h3 className="font-extrabold text-slate-900 text-base mb-4">Top Demographics</h3>
          <div className="space-y-3">
            {topCountries.map((c: any) => (
              <div
                key={c.country}
                className="flex items-center justify-between p-2 rounded-xl bg-slate-50/70 text-xs"
              >
                <span className="font-bold text-slate-800 flex items-center gap-2">
                  <span className="text-base">{c.flag}</span> {c.country}
                </span>
                <span className="font-black text-purple-700 bg-purple-50 px-2.5 py-1 rounded-lg">
                  {c.percentage}%
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ── Audit Log & Pending Sellers Approvals ────────────────────── */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: '24px',
          width: '100%',
        }}
      >
        <div className="card">
          <div className="card-header">
            <div className="card-title">Recent Audit Log</div>
          </div>
          {data?.auditLogs?.slice(0, 5).map((log: AuditLog) => (
            <div key={log.id} className="row-item" style={{ fontSize: '11px' }}>
              <div
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: log.action.includes('SUSPENDED') ? '#E24B4A' : '#1D9E75',
                }}
              />
              <div style={{ flex: 1 }}>
                <span style={{ fontWeight: 600 }}>{log.admin?.name}</span>
                <span style={{ color: '#64748b' }}>
                  {' '}
                  {log.action.replace(/_/g, ' ').toLowerCase()}{' '}
                </span>
                <span style={{ fontWeight: 500 }}>{log.details}</span>
              </div>
              <div style={{ color: '#94a3b8' }}>
                {new Date(log.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            </div>
          ))}
          {!data?.auditLogs?.length && (
            <div className="py-10 text-center text-xs text-slate-400">
              No administrative actions have been logged yet.
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-header flex items-center justify-between">
            <div className="card-title flex items-center gap-2">
              <span>Pending Approvals</span>
              {(data?.pendingSellers?.length || 0) + (data?.pendingBrands?.length || 0) > 0 && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  {(data?.pendingSellers?.length || 0) + (data?.pendingBrands?.length || 0)}
                </span>
              )}
            </div>
            <span className="text-[11px] text-slate-400 font-medium">
              Click to inspect registration form
            </span>
          </div>

          {/* Pending Brand Approvals (Multi-Brand Requests) */}
          {data?.pendingBrands?.map((b: any) => (
            <div
              key={b.id}
              className="row-item"
              style={{
                background: '#faf5ff',
                borderRadius: '8px',
                marginBottom: '6px',
                border: '1px solid #e9d5ff',
              }}
            >
              <div style={{ flex: 1 }}>
                <div className="flex items-center gap-2">
                  {b.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={b.logoUrl}
                      alt={b.name}
                      className="w-6 h-6 rounded-full object-cover border"
                    />
                  ) : (
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                      style={{ background: b.accentColor || '#7c3aed' }}
                    >
                      {b.name.charAt(0)}
                    </span>
                  )}
                  <span
                    onClick={() => onSelectBrand?.(b)}
                    style={{
                      fontSize: '13px',
                      fontWeight: 700,
                      color: '#1e293b',
                      cursor: 'pointer',
                    }}
                    className="hover:underline hover:text-purple-700"
                  >
                    {b.name}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200">
                    🏷️ Multi-Brand Request
                  </span>
                </div>
                <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                  Store: <strong className="text-slate-700">{b.seller?.storeName}</strong> • Seller:{' '}
                  {b.seller?.user?.email || b.seller?.user?.name}
                </div>
                {b.description && (
                  <div
                    style={{ fontSize: '11px', color: '#94a3b8', marginTop: '1px' }}
                    className="truncate max-w-md"
                  >
                    &quot;{b.description}&quot;
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button
                  onClick={() => onSelectBrand?.(b)}
                  className="action-btn"
                  style={{
                    borderColor: '#8b5cf6',
                    color: '#6d28d9',
                    background: '#f5f3ff',
                    fontWeight: 600,
                  }}
                >
                  View Details
                </button>
                <button
                  disabled={actionLoading === b.id}
                  onClick={() => handleBrandStatusUpdate?.(b.id, 'ACTIVE')}
                  className="action-btn"
                  style={{
                    borderColor: '#0F6E56',
                    color: '#085041',
                    background: '#ecfdf5',
                    fontWeight: 700,
                  }}
                >
                  Approve Brand
                </button>
                <button
                  disabled={actionLoading === b.id}
                  onClick={() => handleBrandStatusUpdate?.(b.id, 'REJECTED')}
                  className="action-btn"
                  style={{ borderColor: '#A32D2D', color: '#791F1F', background: '#fef2f2' }}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}

          {/* Pending Seller Registrations */}
          {data?.pendingSellers?.slice(0, 5).map((s: SellerProfile) => (
            <div key={s.id} className="row-item">
              <div style={{ flex: 1 }}>
                <div
                  onClick={() => onSelectSeller?.(s)}
                  style={{ fontSize: '12px', fontWeight: 600, color: '#1e293b', cursor: 'pointer' }}
                  className="hover:underline hover:text-indigo-600 flex items-center gap-1.5"
                  title="Click to view seller registration form data"
                >
                  <span>{s.storeName}</span>
                  <span className="text-[10px] text-indigo-500 font-normal">👁️ View Form</span>
                </div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>{s.user?.email}</div>
              </div>
              <div style={{ display: 'flex', gap: '5px' }}>
                <button
                  onClick={() => onSelectSeller?.(s)}
                  className="action-btn"
                  style={{ borderColor: '#64748b', color: '#475569', background: '#f8fafc' }}
                >
                  View Data
                </button>
                <button
                  disabled={actionLoading === s.id}
                  onClick={() => handleStatusUpdate(s.id, 'ACTIVE')}
                  className="action-btn"
                  style={{ borderColor: '#0F6E56', color: '#085041' }}
                >
                  Approve
                </button>
                <button
                  disabled={actionLoading === s.id}
                  onClick={() => handleStatusUpdate(s.id, 'SUSPENDED')}
                  className="action-btn"
                  style={{ borderColor: '#A32D2D', color: '#791F1F' }}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
          <PendingAffiliateRows
            hasOtherItems={!!data?.pendingSellers?.length || !!data?.pendingBrands?.length}
          />
        </div>
      </div>
    </div>
  );
}

interface SellersTabProps {
  data: DashboardData;
  handleStatusUpdate: (id: string, status: SellerStatus) => Promise<void>;
  handleBrandStatusUpdate?: (
    id: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  ) => Promise<void>;
  onDeleteSeller?: (seller: any) => Promise<void>;
  actionLoading: string | null;
  onSelectSeller?: (seller: SellerProfile) => void;
  onSelectBrand?: (brand: any) => void;
}

/**
 * Reusable search input used by every list-style admin tab so admins can
 * type a few characters and instantly narrow the table.
 */
function SearchInput({
  value,
  onChange,
  placeholder,
  count,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  count: string;
}) {
  return (
    <div className="flex items-center gap-3 mb-3">
      <div className="relative flex-1">
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          type="search"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full pl-8 pr-7 py-1.5 rounded-md border border-slate-200 bg-white text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        />
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 px-1"
          >
            ×
          </button>
        )}
      </div>
      <span className="text-[11px] text-slate-400 whitespace-nowrap">{count}</span>
    </div>
  );
}

function SellersTab({
  data,
  handleStatusUpdate,
  handleBrandStatusUpdate,
  onDeleteSeller,
  actionLoading,
  onSelectSeller,
  onSelectBrand,
}: SellersTabProps) {
  const [search, setSearch] = useState('');
  const [expandedSellers, setExpandedSellers] = useState<Record<string, boolean>>({});
  const toggleExpanded = (sellerId: string) => {
    setExpandedSellers(prev => ({ ...prev, [sellerId]: !prev[sellerId] }));
  };

  const q = search.trim().toLowerCase();
  const sellers = (data?.sellers || []).filter((s: SellerProfile) => {
    if (!q) return true;
    return `${s.storeName || ''} ${s.user?.name || ''} ${s.user?.email || ''} ${s.status || ''}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="card">
      <StoreNameRequests />
      <div className="card-header flex items-center justify-between flex-wrap gap-3">
        <div className="card-title">All Sellers</div>
        <a
          href="/api/admin/export/merchant-warehouses"
          download
          className="px-4 py-2 bg-[#1e3b8a] text-white text-xs font-bold rounded-lg hover:bg-[#16307a] transition-all shadow-sm flex items-center gap-2"
        >
          🏢 Download Merchant Warehouses Excel (Merchant_Warehouses.xlsx)
        </a>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search sellers by store, owner, email or status…"
        count={`${sellers.length} / ${data?.sellers?.length || 0}`}
      />
      <div className="row-item font-bold text-[11px] text-slate-400 uppercase">
        <span className="flex-1">Store Name / Owner</span>
        <span className="w-28 text-center">Status</span>
        <span className="w-32 text-center">Plan</span>
        <span className="w-28 text-right">Balance</span>
        <span className="w-72 text-right">Actions</span>
      </div>
      {sellers.map((s: any) => {
        const isMulti = !!s.isMultiBrand;
        const displayBrands =
          s.brands && s.brands.length > 0
            ? s.brands
            : isMulti
              ? [
                  {
                    id: `primary-${s.id}`,
                    sellerId: s.id,
                    name: s.storeName,
                    nameAr: null,
                    slug:
                      s.storeName
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)/g, '') || 'brand',
                    description: s.description || `${s.storeName} official brand`,
                    logoUrl: s.logoUrl,
                    accentColor: '#0f6b50',
                    status: s.status,
                    createdAt: s.createdAt,
                    _count: { products: s.products?.length || 0 },
                    products: s.products || [],
                  },
                ]
              : [];
        const pendingBrands = displayBrands.filter((b: any) => b.status === 'PENDING_APPROVAL');
        const isExpanded = !!expandedSellers[s.id];

        return (
          <div key={s.id} className="row-item flex-col items-stretch gap-2 py-3">
            <div className="flex items-center w-full">
              <div style={{ flex: 1 }}>
                <div
                  onClick={() => onSelectSeller?.(s)}
                  style={{ fontSize: '12px', fontWeight: 600, color: '#1e293b', cursor: 'pointer' }}
                  className="hover:underline hover:text-indigo-600"
                >
                  {s.storeName}
                </div>
                <div style={{ fontSize: '11px', color: '#64748b' }}>
                  {s.user?.name} {s.user?.email ? `(${s.user.email})` : ''}
                </div>
                {isMulti && (
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      toggleExpanded(s.id);
                    }}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition border cursor-pointer group shadow-xs"
                    style={{
                      background: isExpanded ? '#f5f3ff' : '#faf5ff',
                      borderColor: isExpanded ? '#c4b5fd' : '#e9d5ff',
                      color: '#6b21a8',
                    }}
                    title={isExpanded ? 'Hide multi-brand details' : 'Show multi-brand details'}
                  >
                    <svg
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${isExpanded ? 'rotate-90 text-purple-700' : 'text-purple-500'}`}
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <span>Brands ({displayBrands.length})</span>
                    {pendingBrands.length > 0 && (
                      <span className="ml-1 px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-amber-200 text-amber-900 border border-amber-300">
                        ⏳ {pendingBrands.length} pending
                      </span>
                    )}
                  </button>
                )}
              </div>
              <div className="w-28 flex justify-center">
                <span
                  className={`badge ${s.status === 'ACTIVE' ? 'b-active' : s.status === 'PENDING_APPROVAL' ? 'b-pending' : 'b-banned'}`}
                >
                  {s.status}
                </span>
              </div>
              <div className="w-32 flex justify-center items-center flex-col gap-0.5">
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 700,
                    padding: '3px 8px',
                    borderRadius: '99px',
                    background: isMulti ? '#fef3c7' : '#f1f5f9',
                    color: isMulti ? '#92400e' : '#64748b',
                    border: isMulti ? '1px solid #fcd34d' : '1px solid #e2e8f0',
                  }}
                >
                  {isMulti ? `MULTI-BRAND (${displayBrands.length})` : 'SINGLE BRAND'}
                </span>
                {pendingBrands.length > 0 && (
                  <span className="text-[9px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full border border-amber-300">
                    ⏳ {pendingBrands.length} brand pending
                  </span>
                )}
              </div>
              <div className="w-28 text-right text-sm font-medium">
                {s.balance?.toLocaleString()} EGP
              </div>
              <div className="w-72 text-right flex justify-end gap-1.5 items-center">
                <button
                  disabled={actionLoading === s.id}
                  onClick={async () => {
                    try {
                      const res = await fetch('/api/admin/sellers/multi-brand', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ sellerId: s.id, isMultiBrand: !isMulti }),
                      });
                      const resData = await res.json();
                      if (!res.ok) throw new Error(resData.message || 'Failed to update plan');
                      s.isMultiBrand = !isMulti;
                      alert(resData.message);
                      window.location.reload();
                    } catch (err) {
                      alert((err as Error).message);
                    }
                  }}
                  className="action-btn"
                  style={{
                    background: isMulti ? '#ffffff' : '#0f6b50',
                    color: isMulti ? '#0f1f1a' : '#ffffff',
                    borderColor: isMulti ? '#d6e2dd' : '#0f6b50',
                    fontWeight: 700,
                    fontSize: '11px',
                  }}
                  title={
                    isMulti ? 'Downgrade seller to single brand' : 'Upgrade seller to multi-brand'
                  }
                >
                  {isMulti ? 'Downgrade' : 'Upgrade Multi-Brand'}
                </button>
                <button
                  onClick={() => onSelectSeller?.(s)}
                  className="action-btn"
                  style={{ background: '#f1f5f9', color: '#475569' }}
                >
                  Details
                </button>
                <button
                  disabled={actionLoading === s.id}
                  onClick={() =>
                    handleStatusUpdate(s.id, s.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE')
                  }
                  className="action-btn"
                >
                  {s.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                </button>
                {(s.status === 'SUSPENDED' ||
                  s.status === 'BANNED' ||
                  s.status === 'PENDING_APPROVAL') && (
                  <button
                    disabled={actionLoading === s.id}
                    onClick={() => onDeleteSeller?.(s)}
                    className="action-btn"
                    style={{
                      background: '#fef2f2',
                      color: '#dc2626',
                      borderColor: '#fecaca',
                      fontWeight: 600,
                    }}
                    title="Delete seller account"
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>

            {/* If seller is multi-brand and expanded, show all brands with full details */}
            {isMulti && isExpanded && (
              <div className="w-full mt-2 p-4 bg-gradient-to-br from-purple-50/80 via-slate-50 to-indigo-50/60 rounded-xl border border-purple-200 shadow-xs space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-purple-100 flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                      🏷️ Brands Portfolio for {s.storeName} ({displayBrands.length})
                    </span>
                    <span className="text-[10px] text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full font-bold border border-purple-200">
                      Multi-Brand Owner
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 font-medium">
                    Click any brand to inspect complete details, products &amp; sales
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {displayBrands.map((b: any) => {
                    const prodCount = b._count?.products ?? b.products?.length ?? 0;
                    return (
                      <div
                        key={b.id}
                        onClick={() => onSelectBrand?.({ ...b, seller: s })}
                        className="p-3.5 bg-white rounded-xl border border-slate-200 hover:border-purple-400 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between group relative"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 mb-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              {b.logoUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={b.logoUrl}
                                  alt={b.name}
                                  className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0 shadow-xs"
                                />
                              ) : (
                                <div
                                  className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-xs"
                                  style={{ background: b.accentColor || '#7c3aed' }}
                                >
                                  {b.name?.charAt(0) || 'B'}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 truncate group-hover:text-purple-700 flex items-center gap-1.5">
                                  {b.name}
                                  {b.nameAr && (
                                    <span className="text-[10px] font-normal text-slate-400">
                                      ({b.nameAr})
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] font-mono text-slate-500 truncate">
                                  /brand/{b.slug}
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[9px] font-bold px-2 py-0.5 rounded-md uppercase shrink-0 ${
                                b.status === 'ACTIVE'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : b.status === 'PENDING_APPROVAL'
                                    ? 'bg-amber-50 text-amber-900 border border-amber-300 font-bold'
                                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {b.status}
                            </span>
                          </div>

                          {b.description && (
                            <p className="text-[11px] text-slate-600 line-clamp-2 mb-2.5 leading-relaxed">
                              {b.description}
                            </p>
                          )}
                        </div>

                        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-600">
                          <span className="flex items-center gap-1">
                            <span>📦</span>
                            <strong className="text-slate-800 font-semibold">
                              {prodCount}
                            </strong>{' '}
                            products
                          </span>
                          <div className="flex items-center gap-1.5">
                            {b.status === 'PENDING_APPROVAL' && (
                              <button
                                type="button"
                                disabled={actionLoading === b.id}
                                onClick={e => {
                                  e.stopPropagation();
                                  handleBrandStatusUpdate?.(b.id, 'ACTIVE');
                                }}
                                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-bold cursor-pointer transition shadow-xs"
                                title="Approve this brand"
                              >
                                ✓ Approve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onSelectBrand?.({ ...b, seller: s });
                              }}
                              className="px-2.5 py-1 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-lg text-[10px] font-bold border border-purple-200 transition cursor-pointer"
                            >
                              Details &rarr;
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
      {sellers.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-400">
          {q ? `No sellers match "${search}".` : 'No sellers yet.'}
        </div>
      )}
    </div>
  );
}

interface SellerDetailsModalProps {
  seller: any;
  allOrders: any[];
  onClose: () => void;
  handleStatusUpdate: (id: string, status: SellerStatus) => Promise<void>;
  handleBrandStatusUpdate?: (
    id: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  ) => Promise<void>;
  onSelectBrand?: (brand: any) => void;
  onDeleteSeller?: (seller: any) => Promise<void>;
  actionLoading: string | null;
}

function SellerDetailsModal({
  seller,
  allOrders,
  onClose,
  handleStatusUpdate,
  handleBrandStatusUpdate,
  onSelectBrand,
  onDeleteSeller,
  actionLoading,
}: SellerDetailsModalProps) {
  const effectiveRate =
    seller?.commissionRate === 0.15 || !seller?.commissionRate ? 0.1 : seller.commissionRate;
  const [commissionInput, setCommissionInput] = useState(String(Math.round(effectiveRate * 100)));
  const [commissionSaving, setCommissionSaving] = useState(false);
  const [commissionMsg, setCommissionMsg] = useState<string | null>(null);

  useEffect(() => {
    const rate =
      seller?.commissionRate === 0.15 || !seller?.commissionRate ? 0.1 : seller.commissionRate;
    setCommissionInput(String(Math.round(rate * 100)));
  }, [seller?.id, seller?.commissionRate]);

  const productIds = new Set((seller.products || []).map((p: any) => p.id));
  const [productCounts, setProductCounts] = useState<{ active: number; draft: number } | null>(
    null
  );
  useEffect(() => {
    let alive = true;
    fetch(`/api/admin/sellers/${seller.id}/product-counts`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => alive && d && setProductCounts(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [seller.id]);
  const sellerOrders = (allOrders || []).filter((o: any) =>
    o.items?.some((item: any) => productIds.has(item.variant?.productId))
  );
  const revenue = sellerOrders.reduce((acc: number, o: any) => acc + (o.totalAmount ?? 0), 0);
  const delivered = sellerOrders.filter((o: any) => o.status === 'DELIVERED').length;
  const returned = sellerOrders.filter((o: any) => o.status === 'RETURNED').length;
  const stats = { orderCount: sellerOrders.length, revenue, delivered, returned };

  const heldBalance = seller.heldBalance ?? 0;
  const nextReleaseAt = seller.nextReleaseAt ?? null;

  async function handleSaveCommission() {
    const pct = parseFloat(commissionInput);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      setCommissionMsg('Enter a valid percentage (0–100)');
      return;
    }
    setCommissionSaving(true);
    setCommissionMsg(null);
    const res = (await updateSellerCommission(seller.id, pct / 100)) as {
      error?: string;
    };
    setCommissionSaving(false);
    if (res?.error) {
      setCommissionMsg(`Error: ${res.error}`);
    } else {
      setCommissionMsg(`Saved — ${pct}% commission applied`);
      seller.commissionRate = pct / 100;
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '24px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '20px',
          width: '820px',
          maxWidth: '100%',
          maxHeight: '90vh',
          overflow: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '24px',
            borderBottom: '1px solid #f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {seller.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={seller.logoUrl}
                alt={seller.storeName}
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '14px',
                  objectFit: 'cover',
                  border: '1px solid #e2e8f0',
                }}
              />
            ) : (
              <div
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '14px',
                  background: 'linear-gradient(135deg,#eef2ff,#c7d2fe)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '26px',
                  fontWeight: '800',
                  color: '#4f46e5',
                }}
              >
                {seller.storeName?.[0]?.toUpperCase() || 'S'}
              </div>
            )}
            <div>
              <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#1e293b', margin: 0 }}>
                {seller.storeName}
              </h3>
              <p style={{ fontSize: '13px', color: '#64748b', margin: '3px 0 6px 0' }}>
                Owned by <strong>{seller.user?.name}</strong>
                {seller.governorate
                  ? ` · ${seller.governorate}${seller.city ? `, ${seller.city}` : ''}`
                  : ''}
              </p>
              <span
                className={`badge ${seller.status === 'ACTIVE' ? 'b-active' : seller.status === 'PENDING_APPROVAL' ? 'b-pending' : 'b-banned'}`}
              >
                {seller.status}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              disabled={actionLoading === seller.id}
              onClick={async () => {
                await handleStatusUpdate(seller.id, 'ACTIVE');
                onClose();
              }}
              style={{
                padding: '7px 16px',
                borderRadius: '8px',
                background: '#e6f4ea',
                border: '1px solid #0F6E56',
                color: '#085041',
                fontSize: '12px',
                fontWeight: '700',
                cursor: 'pointer',
              }}
            >
              Approve Seller
            </button>
            <button
              disabled={actionLoading === seller.id}
              onClick={async () => {
                await handleStatusUpdate(seller.id, 'SUSPENDED');
                onClose();
              }}
              style={{
                padding: '7px 16px',
                borderRadius: '8px',
                background: '#fce8e6',
                border: '1px solid #A32D2D',
                color: '#791F1F',
                fontSize: '12px',
                fontWeight: '700',
                cursor: 'pointer',
              }}
            >
              Reject / Suspend
            </button>
            {(seller.status === 'SUSPENDED' ||
              seller.status === 'BANNED' ||
              seller.status === 'PENDING_APPROVAL') && (
              <button
                disabled={actionLoading === seller.id}
                onClick={async () => {
                  await onDeleteSeller?.(seller);
                }}
                style={{
                  padding: '7px 16px',
                  borderRadius: '8px',
                  background: '#dc2626',
                  border: '1px solid #b91c1c',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer',
                }}
              >
                🗑️ Delete Account
              </button>
            )}
            <button
              onClick={onClose}
              style={{
                border: 'none',
                background: 'none',
                fontSize: '22px',
                color: '#94a3b8',
                cursor: 'pointer',
                padding: '4px 8px',
                lineHeight: 1,
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* 📋 Registration & Business Details Card */}
          <div
            style={{
              background: '#f8fafc',
              borderRadius: '16px',
              padding: '20px',
              border: '1px solid #e2e8f0',
            }}
          >
            <h4
              style={{
                fontSize: '12px',
                fontWeight: '800',
                textTransform: 'uppercase',
                color: '#475569',
                letterSpacing: '0.05em',
                marginBottom: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              📋 Registration & Business Form Data
            </h4>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '16px',
                fontSize: '12px',
              }}
            >
              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Business Type
                </span>
                <strong style={{ color: '#1e293b', fontSize: '13px' }}>
                  {seller.type === 'BUSINESS' ? '🏢 Company (Business)' : '👤 Individual'}
                </strong>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Tax Registration Number
                </span>
                <strong style={{ color: '#1e293b', fontSize: '13px', fontFamily: 'monospace' }}>
                  {seller.taxNumber || 'Not provided'}
                </strong>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Governorate & City
                </span>
                <strong style={{ color: '#1e293b', fontSize: '13px' }}>
                  {seller.governorate
                    ? `${seller.governorate}${seller.city ? `, ${seller.city}` : ''}`
                    : 'Not specified'}
                </strong>
              </div>

              <div style={{ gridColumn: '1 / -1' }}>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Store Description
                </span>
                <div
                  style={{
                    background: '#ffffff',
                    padding: '12px 14px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                    color: '#334155',
                    fontSize: '13px',
                    lineHeight: '1.5',
                  }}
                >
                  {seller.description || 'No store description provided during registration.'}
                </div>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Social Media Links
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {seller.facebookUrl ? (
                    <a
                      href={seller.facebookUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      📘 Facebook Page
                    </a>
                  ) : (
                    <span style={{ color: '#94a3b8' }}>Facebook: None</span>
                  )}
                  {seller.instagramUrl ? (
                    <a
                      href={seller.instagramUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#db2777', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      📷 Instagram Page
                    </a>
                  ) : (
                    <span style={{ color: '#94a3b8' }}>Instagram: None</span>
                  )}
                  {seller.tiktokUrl ? (
                    <a
                      href={seller.tiktokUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: '#0f172a', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      🎵 TikTok Account
                    </a>
                  ) : (
                    <span style={{ color: '#94a3b8' }}>TikTok: None</span>
                  )}
                </div>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    marginBottom: '4px',
                  }}
                >
                  Courier Pickup & Address
                </span>
                <div
                  style={{
                    color: '#334155',
                    lineHeight: '1.5',
                    background: '#ffffff',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid #cbd5e1',
                  }}
                >
                  {seller.pickupStreet || seller.pickupBuilding || seller.pickupZone ? (
                    <>
                      <div>
                        <strong>Address:</strong>{' '}
                        {[
                          seller.pickupStreet,
                          seller.pickupBuilding,
                          seller.pickupZone,
                          seller.pickupSubzone,
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                      {seller.pickupContactName && (
                        <div>
                          <strong>Contact:</strong> {seller.pickupContactName}
                        </div>
                      )}
                      {seller.pickupPhone && (
                        <div>
                          <strong>Phone:</strong> {seller.pickupPhone}
                        </div>
                      )}
                    </>
                  ) : (
                    <em style={{ color: '#94a3b8' }}>No pickup address configured yet</em>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 🏷️ Store Brands & Multi-Brand Requests */}
          {seller.brands && seller.brands.length > 0 && (
            <div
              style={{
                background: '#faf5ff',
                borderRadius: '16px',
                padding: '20px',
                border: '1px solid #e9d5ff',
              }}
            >
              <h4
                style={{
                  fontSize: '12px',
                  fontWeight: '800',
                  textTransform: 'uppercase',
                  color: '#6b21a8',
                  letterSpacing: '0.05em',
                  marginBottom: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                🏷️ Store Brands ({seller.brands.length})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {seller.brands.map((b: any) => (
                  <div
                    key={b.id}
                    style={{
                      background: '#ffffff',
                      border: '1px solid #f3e8ff',
                      borderRadius: '10px',
                      padding: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <span
                        style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          background: b.accentColor || '#7c3aed',
                        }}
                      />
                      <div>
                        <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e293b' }}>
                          {b.name}
                          <span
                            style={{
                              marginLeft: '8px',
                              fontSize: '10px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background:
                                b.status === 'ACTIVE'
                                  ? '#dcfce7'
                                  : b.status === 'PENDING_APPROVAL'
                                    ? '#fef3c7'
                                    : '#fee2e2',
                              color:
                                b.status === 'ACTIVE'
                                  ? '#15803d'
                                  : b.status === 'PENDING_APPROVAL'
                                    ? '#b45309'
                                    : '#b91c1c',
                              fontWeight: '700',
                            }}
                          >
                            {b.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>/brand/{b.slug}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {b.status === 'PENDING_APPROVAL' && handleBrandStatusUpdate && (
                        <>
                          <button
                            type="button"
                            disabled={actionLoading === b.id}
                            onClick={() => handleBrandStatusUpdate(b.id, 'ACTIVE')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border: '1px solid #16a34a',
                              background: '#f0fdf4',
                              color: '#15803d',
                              fontSize: '11px',
                              fontWeight: '700',
                              cursor: 'pointer',
                            }}
                          >
                            Approve Brand
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading === b.id}
                            onClick={() => handleBrandStatusUpdate(b.id, 'REJECTED')}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              border: '1px solid #dc2626',
                              background: '#fef2f2',
                              color: '#b91c1c',
                              fontSize: '11px',
                              fontWeight: '700',
                              cursor: 'pointer',
                            }}
                          >
                            Reject
                          </button>
                        </>
                      )}
                      {b.status === 'ACTIVE' && handleBrandStatusUpdate && (
                        <button
                          type="button"
                          disabled={actionLoading === b.id}
                          onClick={() => handleBrandStatusUpdate(b.id, 'SUSPENDED')}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: '1px solid #cbd5e1',
                            background: '#f8fafc',
                            color: '#64748b',
                            fontSize: '11px',
                            cursor: 'pointer',
                          }}
                        >
                          Suspend Brand
                        </button>
                      )}
                      {onSelectBrand && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSelectBrand({ ...b, seller });
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            border: '1px solid #c4b5fd',
                            background: '#f5f3ff',
                            color: '#6b21a8',
                            fontSize: '11px',
                            fontWeight: '700',
                            cursor: 'pointer',
                          }}
                        >
                          Details &rarr;
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Stats Cards Row */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: '12px' }}>
            {[
              {
                label: 'Active Products',
                value: productCounts ? productCounts.active : '…',
                color: '#059669',
              },
              {
                label: 'Draft Products',
                value: productCounts ? productCounts.draft : '…',
                color: '#d97706',
              },
              { label: 'Total Orders', value: stats.orderCount, color: '#4f46e5' },
              {
                label: 'Total Revenue',
                value: `${stats.revenue.toLocaleString()} EGP`,
                color: '#059669',
              },
              { label: 'Delivered', value: stats.delivered, color: '#0ea5e9' },
              { label: 'Returns', value: stats.returned, color: '#ef4444' },
            ].map(card => (
              <div
                key={card.label}
                style={{
                  background: '#f8fafc',
                  borderRadius: '12px',
                  padding: '14px',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div
                  style={{
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                    color: '#94a3b8',
                    letterSpacing: '0.05em',
                    marginBottom: '6px',
                  }}
                >
                  {card.label}
                </div>
                <div style={{ fontSize: '18px', fontWeight: '800', color: card.color }}>
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          {/* Wallet / Escrow */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div
              style={{
                background: '#f0fdf4',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #bbf7d0',
              }}
            >
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  color: '#15803d',
                  letterSpacing: '0.05em',
                  marginBottom: '6px',
                }}
              >
                Mature Funds (Available)
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#15803d' }}>
                {seller.balance?.toLocaleString() ?? '0'}{' '}
                <span style={{ fontSize: '13px', color: '#4ade80' }}>EGP</span>
              </div>
              <div style={{ fontSize: '11px', color: '#166534', marginTop: '4px' }}>
                Past 14-day escrow window
              </div>
            </div>

            <div
              style={{
                background: '#fffbeb',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #fde68a',
              }}
            >
              <div
                style={{
                  fontSize: '10px',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  color: '#b45309',
                  letterSpacing: '0.05em',
                  marginBottom: '6px',
                }}
              >
                In Escrow (Held)
              </div>
              <div style={{ fontSize: '22px', fontWeight: '800', color: '#b45309' }}>
                {heldBalance.toLocaleString()}{' '}
                <span style={{ fontSize: '13px', color: '#fbbf24' }}>EGP</span>
              </div>
              <div style={{ fontSize: '11px', color: '#92400e', marginTop: '4px' }}>
                {nextReleaseAt
                  ? `Next release: ${new Date(nextReleaseAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
                  : 'No pending escrow'}
              </div>
            </div>
          </div>

          {/* Owner & Commission */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
            <div>
              <h4
                style={{
                  fontSize: '11px',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                  letterSpacing: '0.05em',
                  marginBottom: '10px',
                }}
              >
                👤 Owner Details
              </h4>
              <ul
                style={{
                  listStyle: 'none',
                  padding: 0,
                  margin: 0,
                  fontSize: '12px',
                  color: '#334155',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '7px',
                }}
              >
                <li>
                  <strong>Name:</strong> {seller.user?.name || 'Not provided'}
                </li>
                <li>
                  <strong>Email:</strong> {seller.user?.email}
                </li>
                <li>
                  <strong>Phone:</strong> {seller.user?.phone || 'Not provided'}
                </li>
                <li>
                  <strong>Email verified:</strong>{' '}
                  {seller.user?.emailVerified
                    ? `✅ ${new Date(seller.user.emailVerified).toLocaleDateString()}`
                    : '❌ Unverified'}
                </li>
                <li>
                  <strong>Joined:</strong>{' '}
                  {new Date(seller.user?.createdAt || seller.createdAt).toLocaleDateString()}
                </li>
                <li>
                  <strong>Bank account:</strong>{' '}
                  {seller.bankAccount || <em style={{ color: '#94a3b8' }}>Not configured</em>}
                </li>
              </ul>
            </div>

            {/* Commission editor */}
            <div>
              <h4
                style={{
                  fontSize: '11px',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                  letterSpacing: '0.05em',
                  marginBottom: '10px',
                }}
              >
                ⚙️ Platform Commission
              </h4>
              <p style={{ fontSize: '11px', color: '#64748b', marginBottom: '10px' }}>
                Override the per-seller commission rate. Default is 10%.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={commissionInput}
                  onChange={e => setCommissionInput(e.target.value)}
                  style={{
                    width: '80px',
                    padding: '6px 8px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '13px',
                    fontWeight: '600',
                    textAlign: 'center',
                  }}
                />
                <span style={{ fontSize: '13px', color: '#64748b' }}>%</span>
                <button
                  onClick={handleSaveCommission}
                  disabled={commissionSaving}
                  style={{
                    padding: '7px 14px',
                    borderRadius: '8px',
                    background: commissionSaving ? '#e2e8f0' : '#4f46e5',
                    border: 'none',
                    color: commissionSaving ? '#94a3b8' : '#fff',
                    fontSize: '12px',
                    fontWeight: '600',
                    cursor: commissionSaving ? 'default' : 'pointer',
                  }}
                >
                  {commissionSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
              {commissionMsg && (
                <p
                  style={{
                    fontSize: '11px',
                    marginTop: '6px',
                    color: commissionMsg.startsWith('Error') ? '#ef4444' : '#059669',
                  }}
                >
                  {commissionMsg}
                </p>
              )}
            </div>
          </div>

          {/* Listings */}
          <div>
            <h4
              style={{
                fontSize: '11px',
                fontWeight: '700',
                textTransform: 'uppercase',
                color: '#94a3b8',
                letterSpacing: '0.05em',
                marginBottom: '10px',
              }}
            >
              📦 Listings ({seller.products?.length || 0})
            </h4>
            {seller.products && seller.products.length > 0 ? (
              <div
                style={{
                  maxHeight: '160px',
                  overflow: 'auto',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  background: '#f8fafc',
                }}
              >
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid #e2e8f0',
                        color: '#64748b',
                        position: 'sticky',
                        top: 0,
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '8px 12px', textAlign: 'left', fontWeight: '600' }}>
                        Product
                      </th>
                      <th style={{ padding: '8px 12px', textAlign: 'right', fontWeight: '600' }}>
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {seller.products.map((p: any) => (
                      <tr key={p.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '7px 12px', color: '#1e293b' }}>{p.title}</td>
                        <td style={{ padding: '7px 12px', textAlign: 'right' }}>
                          <span
                            className={`badge ${p.published ? 'b-active' : 'b-pending'}`}
                            style={{ fontSize: '9px' }}
                          >
                            {p.published ? 'LIVE' : 'DRAFT'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p style={{ fontSize: '12px', color: '#94a3b8', fontStyle: 'italic', margin: 0 }}>
                No listings yet.
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid #f1f5f9',
            background: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            borderBottomLeftRadius: '20px',
            borderBottomRightRadius: '20px',
          }}
        >
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              disabled={actionLoading === seller.id}
              onClick={async () => {
                await handleStatusUpdate(seller.id, 'ACTIVE');
                onClose();
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                color: '#15803d',
                fontSize: '12px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              Approve Seller
            </button>
            <button
              disabled={actionLoading === seller.id}
              onClick={async () => {
                await handleStatusUpdate(seller.id, 'SUSPENDED');
                onClose();
              }}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#ef4444',
                fontSize: '12px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              Reject / Suspend Seller
            </button>
            {(seller.status === 'SUSPENDED' ||
              seller.status === 'BANNED' ||
              seller.status === 'PENDING_APPROVAL') && (
              <button
                disabled={actionLoading === seller.id}
                onClick={async () => {
                  await onDeleteSeller?.(seller);
                }}
                style={{
                  padding: '8px 16px',
                  borderRadius: '8px',
                  background: '#dc2626',
                  border: '1px solid #b91c1c',
                  color: '#ffffff',
                  fontSize: '12px',
                  fontWeight: '600',
                  cursor: 'pointer',
                }}
              >
                🗑️ Delete Account
              </button>
            )}
          </div>
          <button
            onClick={onClose}
            style={{
              padding: '8px 20px',
              borderRadius: '8px',
              background: '#f1f5f9',
              border: 'none',
              color: '#475569',
              fontSize: '12px',
              fontWeight: '600',
              cursor: 'pointer',
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface BrandDetailsModalProps {
  brand: any;
  allOrders?: any[];
  onClose: () => void;
  handleBrandStatusUpdate: (
    id: string,
    status: 'ACTIVE' | 'REJECTED' | 'SUSPENDED'
  ) => Promise<void>;
  onSelectSeller?: (seller: any) => void;
  actionLoading: string | null;
}

function BrandDetailsModal({
  brand,
  allOrders = [],
  onClose,
  handleBrandStatusUpdate,
  onSelectSeller,
  actionLoading,
}: BrandDetailsModalProps) {
  if (!brand) return null;

  // Resolve brand products from brand.products or fallback to seller.products matching brand
  const brandProducts =
    brand.products && brand.products.length > 0
      ? brand.products
      : (brand.seller?.products || []).filter(
          (p: any) => p.brandId === brand.id || p.brand === brand.name
        );

  const brandProductIds = new Set(brandProducts.map((p: any) => p.id));
  const brandOrders = (allOrders || []).filter((o: any) =>
    o.items?.some((item: any) => brandProductIds.has(item.variant?.productId))
  );

  const brandRevenue = brandOrders.reduce((acc: number, o: any) => acc + (o.totalAmount ?? 0), 0);
  const deliveredCount = brandOrders.filter((o: any) => o.status === 'DELIVERED').length;
  const returnedCount = brandOrders.filter((o: any) => o.status === 'RETURNED').length;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 9999,
        padding: '24px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '20px',
          width: '820px',
          maxWidth: '100%',
          maxHeight: '90vh',
          overflow: 'auto',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
          display: 'flex',
          flexDirection: 'column',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          style={{
            padding: '24px',
            borderBottom: '1px solid #f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '16px',
            flexWrap: 'wrap',
            background: '#faf5ff',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            {brand.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={brand.logoUrl}
                alt={brand.name}
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '16px',
                  objectFit: 'cover',
                  border: '1px solid #e9d5ff',
                  boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
                }}
              />
            ) : (
              <div
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '16px',
                  background: brand.accentColor || '#7c3aed',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '26px',
                  fontWeight: '800',
                  color: '#ffffff',
                  boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)',
                }}
              >
                {brand.name?.[0]?.toUpperCase() || 'B'}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 style={{ fontSize: '20px', fontWeight: '800', color: '#1e293b', margin: 0 }}>
                  {brand.name}
                </h3>
                {brand.nameAr && (
                  <span className="text-sm font-semibold text-slate-500">({brand.nameAr})</span>
                )}
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 border border-purple-200">
                  🏷️ Multi-Brand
                </span>
              </div>
              <p style={{ fontSize: '13px', color: '#64748b', margin: '3px 0 6px 0' }}>
                Store: <strong>{brand.seller?.storeName || 'Primary Store'}</strong>
                {brand.seller?.user?.name ? ` · Owned by ${brand.seller.user.name}` : ''}
              </p>
              <span
                className={`font-bold px-2 py-0.5 rounded-md text-[11px] uppercase ${
                  brand.status === 'ACTIVE'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : brand.status === 'PENDING_APPROVAL'
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-rose-100 text-rose-800 border border-rose-300'
                }`}
              >
                {brand.status}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {brand.status === 'PENDING_APPROVAL' && (
              <>
                <button
                  disabled={actionLoading === brand.id}
                  onClick={async () => {
                    await handleBrandStatusUpdate(brand.id, 'ACTIVE');
                    onClose();
                  }}
                  style={{
                    padding: '7px 16px',
                    borderRadius: '8px',
                    background: '#e6f4ea',
                    border: '1px solid #0F6E56',
                    color: '#085041',
                    fontSize: '12px',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  ✓ Approve Brand
                </button>
                <button
                  disabled={actionLoading === brand.id}
                  onClick={async () => {
                    await handleBrandStatusUpdate(brand.id, 'REJECTED');
                    onClose();
                  }}
                  style={{
                    padding: '7px 16px',
                    borderRadius: '8px',
                    background: '#fce8e6',
                    border: '1px solid #A32D2D',
                    color: '#791F1F',
                    fontSize: '12px',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  Reject
                </button>
              </>
            )}

            {brand.status === 'ACTIVE' && (
              <button
                disabled={actionLoading === brand.id}
                onClick={async () => {
                  await handleBrandStatusUpdate(brand.id, 'SUSPENDED');
                  onClose();
                }}
                style={{
                  padding: '7px 16px',
                  borderRadius: '8px',
                  background: '#fce8e6',
                  border: '1px solid #A32D2D',
                  color: '#791F1F',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer',
                }}
              >
                Suspend Brand
              </button>
            )}

            {(brand.status === 'SUSPENDED' || brand.status === 'REJECTED') && (
              <button
                disabled={actionLoading === brand.id}
                onClick={async () => {
                  await handleBrandStatusUpdate(brand.id, 'ACTIVE');
                  onClose();
                }}
                style={{
                  padding: '7px 16px',
                  borderRadius: '8px',
                  background: '#e6f4ea',
                  border: '1px solid #0F6E56',
                  color: '#085041',
                  fontSize: '12px',
                  fontWeight: '700',
                  cursor: 'pointer',
                }}
              >
                ✓ Re-activate Brand
              </button>
            )}

            <button
              onClick={onClose}
              style={{
                border: 'none',
                background: 'none',
                fontSize: '22px',
                color: '#94a3b8',
                cursor: 'pointer',
                padding: '4px 8px',
                lineHeight: 1,
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* 4 KPI Metrics */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
              gap: '12px',
            }}
          >
            <div
              style={{
                background: '#f8fafc',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  fontSize: '10px',
                  color: '#64748b',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                }}
              >
                Total Products
              </span>
              <div
                style={{
                  fontSize: '22px',
                  fontWeight: '800',
                  color: '#1e293b',
                  marginTop: '4px',
                }}
              >
                {brandProducts.length}
              </div>
            </div>

            <div
              style={{
                background: '#f8fafc',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  fontSize: '10px',
                  color: '#64748b',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                }}
              >
                Brand Orders
              </span>
              <div
                style={{
                  fontSize: '22px',
                  fontWeight: '800',
                  color: '#1e293b',
                  marginTop: '4px',
                }}
              >
                {brandOrders.length}
              </div>
            </div>

            <div
              style={{
                background: '#f8fafc',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  fontSize: '10px',
                  color: '#64748b',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                }}
              >
                Brand Revenue
              </span>
              <div
                style={{
                  fontSize: '22px',
                  fontWeight: '800',
                  color: '#0f6b50',
                  marginTop: '4px',
                }}
              >
                {brandRevenue.toLocaleString()} EGP
              </div>
            </div>

            <div
              style={{
                background: '#f8fafc',
                borderRadius: '12px',
                padding: '16px',
                border: '1px solid #e2e8f0',
              }}
            >
              <span
                style={{
                  fontSize: '10px',
                  color: '#64748b',
                  fontWeight: '700',
                  textTransform: 'uppercase',
                }}
              >
                Delivered / Returned
              </span>
              <div
                style={{
                  fontSize: '16px',
                  fontWeight: '800',
                  color: '#1e293b',
                  marginTop: '6px',
                }}
              >
                <span className="text-emerald-700 font-bold">{deliveredCount}</span> /{' '}
                <span className="text-rose-600">{returnedCount}</span>
              </div>
            </div>
          </div>

          {/* 📋 Brand & Storefront Identity Card */}
          <div
            style={{
              background: '#f8fafc',
              borderRadius: '16px',
              padding: '20px',
              border: '1px solid #e2e8f0',
            }}
          >
            <h4
              style={{
                fontSize: '12px',
                fontWeight: '800',
                textTransform: 'uppercase',
                color: '#475569',
                letterSpacing: '0.05em',
                marginBottom: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              🏷️ Brand Identity &amp; Storefront Details
            </h4>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '16px',
                fontSize: '12px',
              }}
            >
              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Storefront URL
                </span>
                <div className="flex items-center gap-2 mt-1">
                  <span className="font-mono text-slate-800 font-semibold text-xs">
                    /brand/{brand.slug}
                  </span>
                  <a
                    href={`/brand/${brand.slug}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5"
                  >
                    Open ↗
                  </a>
                </div>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Brand Accent Color
                </span>
                <div className="flex items-center gap-2 mt-1">
                  <span
                    className="w-4 h-4 rounded-full border shadow-xs"
                    style={{ background: brand.accentColor || '#7c3aed' }}
                  />
                  <code className="text-slate-800 font-mono text-xs font-semibold">
                    {brand.accentColor || '#7c3aed'}
                  </code>
                </div>
              </div>

              <div>
                <span
                  style={{
                    color: '#94a3b8',
                    display: 'block',
                    fontSize: '10px',
                    fontWeight: '700',
                    textTransform: 'uppercase',
                  }}
                >
                  Created At
                </span>
                <strong style={{ color: '#1e293b' }}>
                  {brand.createdAt ? new Date(brand.createdAt).toLocaleString() : 'N/A'}
                </strong>
              </div>

              {brand.description && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <span
                    style={{
                      color: '#94a3b8',
                      display: 'block',
                      fontSize: '10px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                    }}
                  >
                    Brand Description / Bio
                  </span>
                  <p className="text-slate-700 text-xs mt-1 leading-relaxed bg-white p-3 rounded-lg border border-slate-200">
                    {brand.description}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 👤 Owner & Store Account Association Card */}
          {brand.seller && (
            <div
              style={{
                background: '#faf5ff',
                borderRadius: '16px',
                padding: '20px',
                border: '1px solid #e9d5ff',
              }}
            >
              <div className="flex items-center justify-between mb-3.5 flex-wrap gap-2">
                <h4
                  style={{
                    fontSize: '12px',
                    fontWeight: '800',
                    textTransform: 'uppercase',
                    color: '#6b21a8',
                    letterSpacing: '0.05em',
                    margin: 0,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  🏢 Parent Store Account
                </h4>
                {onSelectSeller && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSeller(brand.seller);
                    }}
                    className="text-xs font-bold text-purple-700 hover:text-purple-900 bg-white hover:bg-purple-50 px-3 py-1 rounded-lg border border-purple-200 transition cursor-pointer"
                  >
                    Inspect Full Store Account &rarr;
                  </button>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                  gap: '12px',
                  fontSize: '12px',
                }}
              >
                <div>
                  <span
                    style={{
                      color: '#9333ea',
                      display: 'block',
                      fontSize: '10px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                    }}
                  >
                    Store Name
                  </span>
                  <strong style={{ color: '#1e293b' }}>{brand.seller.storeName}</strong>
                </div>
                <div>
                  <span
                    style={{
                      color: '#9333ea',
                      display: 'block',
                      fontSize: '10px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                    }}
                  >
                    Owner Name
                  </span>
                  <span style={{ color: '#1e293b' }}>{brand.seller.user?.name || 'N/A'}</span>
                </div>
                <div>
                  <span
                    style={{
                      color: '#9333ea',
                      display: 'block',
                      fontSize: '10px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                    }}
                  >
                    Owner Email
                  </span>
                  <span style={{ color: '#1e293b' }}>{brand.seller.user?.email || 'N/A'}</span>
                </div>
                <div>
                  <span
                    style={{
                      color: '#9333ea',
                      display: 'block',
                      fontSize: '10px',
                      fontWeight: '700',
                      textTransform: 'uppercase',
                    }}
                  >
                    Phone
                  </span>
                  <span style={{ color: '#1e293b' }}>{brand.seller.user?.phone || 'N/A'}</span>
                </div>
              </div>
            </div>
          )}

          {/* 📦 Brand Catalog Products */}
          <div
            style={{
              background: '#f8fafc',
              borderRadius: '16px',
              padding: '20px',
              border: '1px solid #e2e8f0',
            }}
          >
            <h4
              style={{
                fontSize: '12px',
                fontWeight: '800',
                textTransform: 'uppercase',
                color: '#475569',
                letterSpacing: '0.05em',
                marginBottom: '14px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              📦 Brand Products Catalog ({brandProducts.length})
            </h4>

            {brandProducts.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-400 bg-white rounded-xl border border-slate-200">
                No products have been added under this brand yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                {brandProducts.map((p: any) => {
                  const imgUrl =
                    Array.isArray(p.images) && p.images[0]?.url
                      ? p.images[0].url
                      : typeof p.images === 'string'
                        ? p.images
                        : '/placeholder-product.png';
                  return (
                    <div
                      key={p.id}
                      className="flex items-center gap-3 p-2.5 bg-white rounded-xl border border-slate-200 text-xs"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imgUrl}
                        alt={p.title}
                        className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-800 truncate">{p.title}</div>
                        <div className="text-[11px] text-slate-500 font-semibold">
                          {p.basePrice?.toLocaleString() ?? 0} EGP
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          p.published
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-slate-100 text-slate-600 border border-slate-200'
                        }`}
                      >
                        {p.published ? 'Live' : 'Draft'}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '16px 24px',
            borderTop: '1px solid #f1f5f9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: '10px',
            background: '#f8fafc',
          }}
        >
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-600 hover:bg-slate-200 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface UsersTabProps {
  data: DashboardData;
  onDelete: (id: string, email: string) => Promise<void>;
  onEdit: (user: User) => void;
  onCreateClick: () => void;
  isCoAdmin?: boolean;
}

function UsersTab({ data, onDelete, onEdit, onCreateClick, isCoAdmin }: UsersTabProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<
    'all' | 'BUYER' | 'SELLER' | 'ADMIN' | 'CO_ADMIN' | 'AFFILIATE'
  >('all');
  const [resettingEmails, setResettingEmails] = useState<Record<string, boolean>>({});
  const [viewingUserId, setViewingUserId] = useState<string | null>(null);

  const handleSendResetLink = async (email: string) => {
    setResettingEmails(prev => ({ ...prev, [email]: true }));
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      if (res.ok) {
        alert('Reset password link has been sent to ' + email);
      } else {
        alert('Failed to send reset link.');
      }
    } catch (err) {
      alert('Error: ' + (err as Error).message);
    } finally {
      setResettingEmails(prev => ({ ...prev, [email]: false }));
    }
  };

  const q = search.trim().toLowerCase();
  const users = (data?.users || []).filter((u: User) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (!q) return true;
    return `${u.name || ''} ${u.email || ''}`.toLowerCase().includes(q);
  });

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">User Registry</div>
        <button
          onClick={onCreateClick}
          style={{
            background: '#534AB7',
            color: '#fff',
            fontSize: '11px',
            fontWeight: 600,
            padding: '6px 14px',
            borderRadius: '6px',
            border: 'none',
            cursor: 'pointer',
          }}
        >
          + Create Account
        </button>
      </div>
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-1">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search users by name or email…"
            className="w-full pl-8 pr-7 py-1.5 rounded-md border border-slate-200 bg-white text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 px-1"
            >
              ×
            </button>
          )}
        </div>
        <select
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value as typeof roleFilter)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        >
          <option value="all">All roles</option>
          <option value="BUYER">Buyers</option>
          <option value="SELLER">Sellers</option>
          <option value="ADMIN">Admins</option>
          <option value="CO_ADMIN">Co-Admins</option>
          <option value="AFFILIATE">Affiliates</option>
        </select>
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {users.length} / {data?.users?.length || 0}
        </span>
      </div>
      <div
        className="row-item"
        style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}
      >
        <div style={{ width: 28 }} />
        <div style={{ flex: 1 }}>Name / Email</div>
        <div style={{ width: 80, textAlign: 'center' }}>Role</div>
        <div style={{ width: 100, textAlign: 'right' }}>Joined</div>
        <div style={{ width: 60 }} />
      </div>
      {users.map((u: User) => (
        <div key={u.id} className="row-item">
          <div
            className="avatar-sm"
            style={{
              background:
                u.role === 'ADMIN'
                  ? '#EEEDFE'
                  : u.role === 'CO_ADMIN'
                    ? '#E0F2FE'
                    : u.role === 'SELLER'
                      ? '#E1F5EE'
                      : '#FFF7ED',
              color:
                u.role === 'ADMIN'
                  ? '#534AB7'
                  : u.role === 'CO_ADMIN'
                    ? '#0369A1'
                    : u.role === 'SELLER'
                      ? '#085041'
                      : '#92400E',
            }}
          >
            {(u.name || '?')[0].toUpperCase()}
          </div>
          <div
            style={{ flex: 1, cursor: 'pointer' }}
            role="button"
            tabIndex={0}
            title="View details"
            onClick={() => setViewingUserId(u.id)}
            onKeyDown={e => e.key === 'Enter' && setViewingUserId(u.id)}
          >
            <div style={{ fontSize: '12px', fontWeight: 500 }} className="hover:underline">
              {u.name}
            </div>
            <div
              style={{
                fontSize: '11px',
                color: '#64748b',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              {u.email}
              {u.emailVerified ? (
                <span
                  style={{ color: '#10b981', fontSize: '9px', fontWeight: 700 }}
                  title="Verified Account"
                >
                  ☑️
                </span>
              ) : (
                <span
                  style={{ color: '#ef4444', fontSize: '9px', fontWeight: 700 }}
                  title="Unverified Account"
                >
                  ⚠️
                </span>
              )}
            </div>
          </div>
          <div style={{ width: 80, textAlign: 'center' }}>
            <span
              className={`badge ${
                (u as any).affiliate
                  ? 'b-new'
                  : u.role === 'ADMIN'
                    ? 'b-new'
                    : u.role === 'CO_ADMIN'
                      ? 'b-coadmin'
                      : u.role === 'SELLER'
                        ? 'b-active'
                        : 'b-pending'
              }`}
              style={
                (u as any).affiliate
                  ? {
                      background: '#f5f3ff',
                      color: '#6d28d9',
                      borderColor: '#ddd6fe',
                    }
                  : u.role === 'CO_ADMIN'
                    ? {
                        background: '#e0f2fe',
                        color: '#0369a1',
                        borderColor: '#bae6fd',
                      }
                    : undefined
              }
            >
              {(u as any).affiliate ? 'AFFILIATE' : u.role === 'CO_ADMIN' ? 'CO-ADMIN' : u.role}
            </span>
          </div>
          <div style={{ fontSize: '11px', color: '#94a3b8', width: 100, textAlign: 'right' }}>
            {new Date(u.createdAt).toLocaleDateString()}
          </div>
          <div
            style={{
              width: 150,
              textAlign: 'right',
              display: 'flex',
              gap: 8,
              justifyContent: 'flex-end',
            }}
          >
            {isCoAdmin && u.role === 'ADMIN' ? (
              <span
                style={{
                  fontSize: '10px',
                  color: '#94a3b8',
                  fontStyle: 'italic',
                  padding: '2px 6px',
                }}
              >
                Protected Admin
              </span>
            ) : (
              <>
                <button
                  className="action-btn"
                  onClick={() => handleSendResetLink(u.email)}
                  disabled={resettingEmails[u.email]}
                  style={{
                    fontSize: '10px',
                    padding: '2px 6px',
                    background: '#e0f2fe',
                    color: '#0369a1',
                    borderColor: '#bae6fd',
                    cursor: 'pointer',
                  }}
                >
                  {resettingEmails[u.email] ? 'Sending...' : 'Reset Link'}
                </button>
                <button
                  className="action-btn"
                  onClick={() => onEdit(u)}
                  style={{ fontSize: '10px', padding: '2px 6px' }}
                >
                  Edit
                </button>
                <button className="del-btn" onClick={() => onDelete(u.id, u.email)}>
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      ))}
      {viewingUserId && (
        <UserDetailsModal userId={viewingUserId} onClose={() => setViewingUserId(null)} />
      )}
      {users.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-400">
          {q || roleFilter !== 'all' ? 'No users match the current filters.' : 'No users found.'}
        </div>
      )}
    </div>
  );
}

interface OrdersTabProps {
  data: DashboardData;
  onRefresh: () => Promise<void>;
}

const ADMIN_ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
  'RETURNED',
] as const;

type OrderStatusValue = (typeof ADMIN_ORDER_STATUSES)[number];

interface ShippingSnapshot {
  fullName?: string;
  phone?: string;
  street?: string;
  city?: string;
  governorate?: string;
  postalCode?: string;
  country?: string;
  email?: string;
}

function safeParseSnapshot(raw: string | null | undefined): ShippingSnapshot {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return typeof v === 'object' && v !== null ? (v as ShippingSnapshot) : {};
  } catch {
    return {};
  }
}

function OrdersTab({ data, onRefresh }: OrdersTabProps) {
  const { confirm } = useConfirm();
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [viewingOrder, setViewingOrder] = useState<Order | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  const q = search.trim().toLowerCase();
  const orders = (data?.orders || []).filter((o: Order) => {
    if (statusFilter !== 'all' && o.status !== statusFilter) return false;
    if (!q) return true;
    return `${o.id} ${o.user?.name || ''} ${o.user?.email || ''} ${o.guestEmail || ''} ${o.paymentMethod || ''}`
      .toLowerCase()
      .includes(q);
  });

  const toggleSelectAll = () => {
    if (selectedOrderIds.length === orders.length) {
      setSelectedOrderIds([]);
    } else {
      setSelectedOrderIds(orders.map((o: Order) => o.id));
    }
  };

  const toggleSelectOrder = (id: string) => {
    setSelectedOrderIds(prev => (prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]));
  };

  const handleExportTemplateBatch = async () => {
    setExporting(true);
    try {
      const res = await fetch('/api/admin/export/orders/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderIds: selectedOrderIds.length > 0 ? selectedOrderIds : undefined,
          status: statusFilter,
        }),
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Orders_NewTemplate_${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast({
        variant: 'success',
        title: 'Excel Export Ready',
        description: 'NewTemplate Excel file downloaded successfully.',
      });
    } catch (err) {
      console.error('[admin/orders] export error:', err);
      toast({
        variant: 'error',
        title: 'Export Failed',
        description: 'Could not generate Excel template.',
      });
    } finally {
      setExporting(false);
    }
  };

  const sendUpdate = async (
    orderId: string,
    body: Record<string, unknown>,
    successLabel: string
  ) => {
    setBusyOrderId(orderId);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          variant: 'error',
          title: 'Update Failed',
          description: payload?.message || `Failed to ${successLabel}`,
        });
        return false;
      }
      await onRefresh();
      toast({
        variant: 'success',
        title: 'Order Updated',
        description: `Successfully performed: ${successLabel}`,
      });
      return true;
    } catch (err) {
      console.error('[admin/orders] update failed:', err);
      toast({ variant: 'error', title: 'Error', description: `Failed to ${successLabel}` });
      return false;
    } finally {
      setBusyOrderId(null);
    }
  };

  const cancelOrder = async (o: Order) => {
    if (o.status === 'CANCELLED' || o.status === 'RETURNED') return;
    const confirmed = await confirm({
      title: 'Cancel Order',
      message: `Cancel order #ORD-${o.id.substring(0, 8)}? This will mark all live items as cancelled.`,
      type: 'danger',
    });
    if (!confirmed) return;
    await sendUpdate(o.id, { status: 'CANCELLED' }, 'cancel order');
  };

  const deleteOrder = async (o: Order) => {
    const confirmed = await confirm({
      title: 'Delete Order',
      message: `Permanently delete order #ORD-${o.id.substring(0, 8)}? This cannot be undone. Stock for live items will be returned.`,
      type: 'danger',
    });
    if (!confirmed) return;
    setBusyOrderId(o.id);
    try {
      const res = await fetch(`/api/admin/orders/${o.id}`, { method: 'DELETE' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          variant: 'error',
          title: 'Delete Failed',
          description: payload?.message || 'Failed to delete order',
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Order Deleted',
        description: 'Order permanently deleted.',
      });
      await onRefresh();
    } catch (err) {
      console.error('[admin/orders] delete failed:', err);
      toast({ variant: 'error', title: 'Error', description: 'Failed to delete order' });
    } finally {
      setBusyOrderId(null);
    }
  };

  return (
    <div className="card">
      <div className="card-header flex items-center justify-between flex-wrap gap-3">
        <div className="card-title">Platform Orders</div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setManualOpen(true)}
            className="px-4 py-2 bg-[#534AB7] text-white text-xs font-bold rounded-lg hover:opacity-90 shadow-sm"
          >
            + New manual order
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportTemplateBatch}
            className="px-4 py-2 bg-[#059669] text-white text-xs font-bold rounded-lg hover:bg-[#047857] transition-all shadow-sm flex items-center gap-2 disabled:opacity-50"
          >
            📦 Export{' '}
            {selectedOrderIds.length > 0 ? `Selected (${selectedOrderIds.length})` : 'All'} Orders
            (NewTemplate.xlsx)
          </button>
        </div>
      </div>
      {manualOpen && (
        <ManualOrderForm
          onClose={() => setManualOpen(false)}
          onCreated={async id => {
            setManualOpen(false);
            await onRefresh();
            toast({
              variant: 'success',
              title: 'Order created',
              description: `#ORD-${id.substring(0, 8)} was added and the seller was notified.`,
            });
          }}
        />
      )}
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search orders by ID, customer, email or payment method…"
            className="w-full pl-8 pr-7 py-1.5 rounded-md border border-slate-200 bg-white text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 px-1"
            >
              ×
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        >
          <option value="all">All status</option>
          {ADMIN_ORDER_STATUSES.map(s => (
            <option key={s} value={s}>
              {s.replace(/_/g, ' ').toLowerCase()}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-slate-400 whitespace-nowrap">
          {orders.length} / {data?.orders?.length || 0}
        </span>
      </div>
      {orders.map((o: Order) => {
        const contactEmail = o.user?.email || o.guestEmail;
        const customerLabel = o.user?.name || 'Guest';
        const isCancelled = o.status === 'CANCELLED' || o.status === 'RETURNED';
        const busy = busyOrderId === o.id;
        const isSelected = selectedOrderIds.includes(o.id);

        return (
          <div key={o.id} className="row-item flex-wrap gap-2 items-center">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleSelectOrder(o.id)}
              className="w-4 h-4 rounded border-slate-300 text-[#534AB7] focus:ring-[#534AB7] cursor-pointer"
            />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-slate-800">
                  #ORD-{o.id.substring(0, 8)}
                </span>
                <span className="text-[10px] text-slate-400">
                  ({new Date(o.createdAt).toLocaleDateString()})
                </span>
                {(o as Order & { source?: string }).source &&
                  (o as Order & { source?: string }).source !== 'WEBSITE' && (
                    <span className="rounded bg-emerald-50 px-1.5 py-px text-[10px] font-semibold text-emerald-700">
                      {(o as Order & { source?: string }).source!.replace('_', ' ').toLowerCase()} ·
                      manual
                    </span>
                  )}
              </div>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                {customerLabel} · {o.items?.length || 0} items
              </div>
              {contactEmail && (
                <div style={{ fontSize: '10px', color: '#94a3b8' }}>
                  {contactEmail}
                  {!o.user && ' (guest)'}
                </div>
              )}
            </div>
            <div className="text-right">
              <div style={{ fontSize: '12px', fontWeight: 600 }}>
                {o.totalAmount?.toLocaleString()} EGP
              </div>
              <div style={{ fontSize: '10px', color: '#94a3b8' }}>{o.paymentMethod}</div>
            </div>
            <select
              value={o.status}
              disabled={busy}
              onChange={e => sendUpdate(o.id, { status: e.target.value }, 'change status')}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
            >
              {ADMIN_ORDER_STATUSES.map(s => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setViewingOrder(o)}
              className="action-btn text-xs font-bold"
              style={{ borderColor: '#0284c7', color: '#0284c7' }}
              title="View complete order details, pickup address & items"
            >
              Details 👁️
            </button>
            <a
              href={`/api/admin/orders/${o.id}/export`}
              download
              className="action-btn text-xs font-bold flex items-center gap-1"
              style={{ borderColor: '#059669', color: '#059669', textDecoration: 'none' }}
              title="Download order Excel (NewTemplate.xlsx)"
            >
              Excel 📥
            </a>
            {o.status === 'PROCESSING' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendUpdate(o.id, { status: 'SHIPPED' }, 'mark shipped')}
                className="action-btn"
                style={{ borderColor: '#0369a1', color: '#0369a1' }}
                title="Courier has picked up — mark order as Shipped"
              >
                Ship
              </button>
            )}
            {o.status === 'SHIPPED' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendUpdate(o.id, { status: 'DELIVERED' }, 'mark delivered')}
                className="action-btn"
                style={{ borderColor: '#15803d', color: '#15803d' }}
                title="Mark order as Delivered"
              >
                Deliver
              </button>
            )}
            <button
              type="button"
              onClick={() => setEditingOrder(o)}
              disabled={busy}
              className="action-btn"
              style={{ borderColor: '#3C3489', color: '#3C3489' }}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => cancelOrder(o)}
              disabled={busy || isCancelled}
              className="action-btn"
              style={{ borderColor: '#A32D2D', color: '#791F1F', opacity: isCancelled ? 0.4 : 1 }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteOrder(o)}
              disabled={busy}
              className="action-btn"
              style={{ borderColor: '#E24B4A', color: '#E24B4A' }}
            >
              Delete
            </button>
          </div>
        );
      })}
      {orders.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-400">
          {q || statusFilter !== 'all' ? 'No orders match the current filters.' : 'No orders yet.'}
        </div>
      )}

      {viewingOrder && (
        <OrderDetailsModal
          order={viewingOrder}
          onClose={() => setViewingOrder(null)}
          onEdit={() => {
            const target = viewingOrder;
            setViewingOrder(null);
            setEditingOrder(target);
          }}
          onRefresh={onRefresh}
        />
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          onClose={() => setEditingOrder(null)}
          onSaved={async () => {
            setEditingOrder(null);
            await onRefresh();
          }}
        />
      )}
    </div>
  );
}

interface OrderDetailsModalProps {
  order: Order;
  onClose: () => void;
  onEdit: () => void;
  onRefresh?: () => Promise<void>;
}

function OrderDetailsModal({ order, onClose, onEdit, onRefresh }: OrderDetailsModalProps) {
  const { toast } = useToast();
  const address: any = safeParseSnapshot(order.shippingAddressSnapshot);
  const items = order.items || [];
  const [currentPaymentStatus, setCurrentPaymentStatus] = useState<string>(
    order.paymentStatus || 'UNPAID'
  );
  const [verifying, setVerifying] = useState(false);

  const handleVerifyPayment = async () => {
    setVerifying(true);
    try {
      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentStatus: 'PAID' }),
      });
      if (!res.ok) throw new Error('Failed to update payment status');
      setCurrentPaymentStatus('PAID');
      toast({
        variant: 'success',
        title: 'Payment Verified',
        description: 'Order payment marked as PAID & Verified ✓',
      });
      if (onRefresh) await onRefresh();
    } catch (err) {
      console.error('Failed to verify payment:', err);
      toast({ variant: 'error', title: 'Error', description: 'Failed to verify payment' });
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box max-w-2xl w-full p-6 space-y-6" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between border-b pb-4">
          <div>
            <h2 className="text-lg font-black text-slate-900">
              Order #{order.id.slice(0, 8).toUpperCase()}
            </h2>
            <p className="text-xs text-slate-500">
              Placed on {new Date(order.createdAt).toLocaleString()}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/api/admin/orders/${order.id}/export`}
              download
              className="px-3 py-1.5 bg-[#059669] text-white text-xs font-bold rounded-lg hover:bg-[#047857] transition-all flex items-center gap-1"
            >
              📥 Export Excel (NewTemplate.xlsx)
            </a>
            <button
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 text-lg font-bold px-2"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Status Badges */}
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold text-slate-500">Status:</span>
          <span className="px-2.5 py-1 bg-blue-50 text-blue-700 font-bold rounded-md border border-blue-200">
            {order.status}
          </span>
          <span className="font-semibold text-slate-500 ml-2">Payment:</span>
          <span
            className={`px-2.5 py-1 font-bold rounded-md border ${currentPaymentStatus === 'PAID' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}
          >
            {order.paymentMethod} ({currentPaymentStatus})
          </span>
        </div>

        {/* Manual Transfer Verification (InstaPay / Vodafone Cash) */}
        {(order.paymentMethod === 'INSTAPAY' || order.paymentMethod === 'VODAFONE_CASH') && (
          <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-4 space-y-3">
            <div className="text-xs font-bold text-purple-900 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <span>{order.paymentMethod === 'INSTAPAY' ? '⚡' : '📲'}</span>
                {order.paymentMethod === 'INSTAPAY'
                  ? 'InstaPay Transfer Details'
                  : 'Vodafone Cash Transfer Details'}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded text-[10px] font-extrabold uppercase ${currentPaymentStatus === 'PAID' ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'}`}
              >
                {currentPaymentStatus === 'PAID' ? 'Verified ✓' : 'Pending Verification'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                <span className="text-slate-400 block text-[10px] font-bold">
                  Sender Phone / Username:
                </span>
                <span className="font-bold text-slate-900 font-mono text-sm">
                  {order.paymentSenderDetail || 'Not provided'}
                </span>
              </div>
              <div className="bg-white p-2.5 rounded-lg border border-purple-100">
                <span className="text-slate-400 block text-[10px] font-bold">
                  Transaction Reference Code:
                </span>
                <span className="font-bold text-slate-900 font-mono text-sm">
                  {order.paymentReference || 'Not provided'}
                </span>
              </div>
            </div>

            {order.paymentReceiptUrl && (
              <div className="bg-white p-3 rounded-lg border border-purple-100 space-y-1.5">
                <span className="text-xs font-bold text-slate-700 block">
                  Uploaded Transfer Receipt Screenshot:
                </span>
                <a
                  href={order.paymentReceiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block group relative"
                >
                  <img
                    src={order.paymentReceiptUrl}
                    alt="Receipt Screenshot"
                    className="max-h-60 w-auto object-contain rounded-lg border border-slate-200 shadow-sm group-hover:opacity-95 transition-opacity"
                  />
                  <span className="block text-[10px] text-purple-700 font-bold mt-1.5 group-hover:underline">
                    🔍 Click to view full-size image in new tab
                  </span>
                </a>
              </div>
            )}

            {/* Direct 1-Click Verification Button */}
            {currentPaymentStatus !== 'PAID' && (
              <div className="pt-2">
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyPayment}
                  className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-lg transition-all shadow-md flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <span>✓</span> {verifying ? 'Verifying...' : 'Verify Payment (Mark as PAID)'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Customer & Delivery Address */}
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="text-xs font-bold text-slate-700 flex items-center gap-1">
            📍 Delivery & Customer Address
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <div>
              <span className="text-slate-500">Customer: </span>
              <strong className="text-slate-800">
                {address.fullName || address.name || order.user?.name || 'Guest'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Phone: </span>
              <strong className="text-slate-800">
                {address.phone || order.user?.phone || 'N/A'}
              </strong>
            </div>
            <div>
              <span className="text-slate-500">Email: </span>
              <span className="text-slate-700">
                {address.email || order.user?.email || order.guestEmail || 'N/A'}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Governorate / City: </span>
              <strong className="text-slate-800">
                {address.governorate || 'Cairo'}, {address.city || ''}
              </strong>
            </div>
            <div className="md:col-span-2">
              <span className="text-slate-500">Detailed Address: </span>
              <span className="text-slate-800 font-medium">
                {[
                  address.street || address.address,
                  address.building,
                  address.floor ? `Floor ${address.floor}` : '',
                  address.apartment ? `Apt ${address.apartment}` : '',
                ]
                  .filter(Boolean)
                  .join(', ') || 'Egypt'}
              </span>
            </div>
          </div>
        </div>

        {/* Items List & Seller Info */}
        <div className="space-y-3">
          <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
            <span>📦 Order Items ({items.length})</span>
            {/* One bill of lading page per product, opened as a printable preview. */}
            <a
              href={`/api/admin/orders/${order.id}/bill-of-lading`}
              target="_blank"
              rel="noopener"
              className="px-2.5 py-1 rounded-md border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50"
            >
              📄 Bill of lading
            </a>
          </div>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden text-xs">
            {items.map((item: any, idx: number) => {
              const seller = item.variant?.product?.seller;
              return (
                <div key={item.id || idx} className="p-3 bg-white space-y-1">
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="font-bold text-slate-800 text-sm">
                        {item.productTitleSnapshot || item.variant?.product?.title}
                      </div>
                      <div className="text-slate-500 text-[11px] gap-2 flex flex-wrap mt-0.5">
                        {item.selectedColor && (
                          <span>
                            Color: <strong>{item.selectedColor}</strong>
                          </span>
                        )}
                        {item.selectedSize && (
                          <span>
                            Size: <strong>{item.selectedSize}</strong>
                          </span>
                        )}
                        <span>
                          Qty: <strong>{item.quantity}</strong>
                        </span>
                        <span>
                          Price: <strong>{(item.priceAtPurchase || 0).toLocaleString()} EGP</strong>
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-bold text-slate-900">
                      {((item.priceAtPurchase || 0) * item.quantity).toLocaleString()} EGP
                      {item.id && item.status !== 'CANCELLED' && (
                        <a
                          href={`/api/admin/orders/${order.id}/bill-of-lading?item=${item.id}`}
                          target="_blank"
                          rel="noopener"
                          title="Bill of lading for this product"
                          className="block mt-1 text-[11px] font-semibold text-blue-600 hover:underline"
                        >
                          📄 Bill of lading
                        </a>
                      )}
                    </div>
                  </div>
                  {/* Seller Warehouse info */}
                  {seller && (
                    <div className="bg-amber-50/60 border border-amber-200/50 rounded-lg p-2 mt-2 text-[11px] text-amber-900">
                      <div className="font-bold text-amber-950 flex items-center justify-between">
                        <span>
                          🏪 Seller: {seller.storeName} (
                          {seller.governorate || seller.city || 'Cairo'})
                        </span>
                        {seller.pickupPhone && <span>📞 Pickup Phone: {seller.pickupPhone}</span>}
                      </div>
                      {seller.pickupStreet && (
                        <div className="text-amber-800 mt-0.5">
                          Pickup Warehouse:{' '}
                          {[seller.pickupStreet, seller.pickupBuilding, seller.pickupZone]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Order Notes & Summary */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t text-xs">
          <div>
            <div className="font-bold text-slate-700 mb-1">📝 Special Instructions / Notes:</div>
            <p className="text-slate-600 bg-slate-50 p-2.5 rounded-lg border border-slate-200 text-[11px]">
              {order.orderNotes || 'No special notes provided.'}
            </p>
          </div>
          <div className="space-y-1.5 text-right font-medium">
            <div className="flex justify-between text-slate-500">
              <span>Subtotal:</span>
              <span>
                {(
                  order.totalAmount -
                  (order.shippingFee || 0) +
                  (order.discountAmount || 0)
                ).toLocaleString()}{' '}
                EGP
              </span>
            </div>
            {order.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-600">
                <span>Discount:</span>
                <span>-{order.discountAmount.toLocaleString()} EGP</span>
              </div>
            )}
            <div className="flex justify-between text-slate-500">
              <span>Shipping Fee:</span>
              <span>{(order.shippingFee || 0).toLocaleString()} EGP</span>
            </div>
            <div className="flex justify-between text-sm font-black text-slate-900 pt-1 border-t">
              <span>Total Amount:</span>
              <span>{order.totalAmount.toLocaleString()} EGP</span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex justify-between items-center pt-4 border-t">
          <button
            type="button"
            onClick={onEdit}
            className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg hover:bg-slate-200 transition-all"
          >
            ✏️ Edit Order
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-800 text-white text-xs font-bold rounded-lg hover:bg-slate-700 transition-all"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

interface EditOrderModalProps {
  order: Order;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

function EditOrderModal({ order, onClose, onSaved }: EditOrderModalProps) {
  const initialSnap = safeParseSnapshot(order.shippingAddressSnapshot);
  const [status, setStatus] = useState<OrderStatusValue>(order.status as OrderStatusValue);
  const [shipping, setShipping] = useState<ShippingSnapshot>({
    fullName: initialSnap.fullName || '',
    phone: initialSnap.phone || '',
    street: initialSnap.street || '',
    city: initialSnap.city || '',
    governorate: initialSnap.governorate || '',
    postalCode: initialSnap.postalCode || '',
    country: initialSnap.country || 'Egypt',
    email: initialSnap.email || '',
  });
  const [orderNotes, setOrderNotes] = useState<string>(order.orderNotes || '');
  const [giftWrapping, setGiftWrapping] = useState<boolean>(Boolean(order.giftWrapping));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = { status };
      // Only send shipping fields that were actually filled in.
      const shippingPayload: Record<string, string> = {};
      for (const [k, v] of Object.entries(shipping)) {
        if (typeof v === 'string' && v.trim()) shippingPayload[k] = v.trim();
      }
      if (Object.keys(shippingPayload).length) body.shipping = shippingPayload;
      body.orderNotes = orderNotes.trim() || null;
      body.giftWrapping = giftWrapping;

      const res = await fetch(`/api/admin/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(payload?.message || 'Failed to update order');
        return;
      }
      await onSaved();
    } catch (err) {
      console.error('[admin/orders] save failed:', err);
      setError('Failed to update order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <div className="modal-title">Edit order #{order.id.substring(0, 8)}</div>
        {error && <div className="error-banner">{error}</div>}

        {/* ── Line items (Task 11) ── */}
        {order.items && order.items.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: '#94a3b8',
                marginBottom: 8,
              }}
            >
              Order Items ({order.items.length})
            </div>
            <div
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 10,
                overflow: 'hidden',
                background: '#f8fafc',
              }}
            >
              {(order.items as any[]).map((item: any, idx: number) => {
                let attrs: Record<string, string> = {};
                try {
                  attrs = JSON.parse(item.variant?.attributes || '{}');
                } catch {}
                const variantTitle = item.variant?.title;
                const isStandard =
                  !variantTitle ||
                  variantTitle === 'Standard' ||
                  variantTitle === item.productTitleSnapshot;
                return (
                  <div
                    key={item.id || idx}
                    style={{
                      padding: '10px 14px',
                      borderBottom:
                        idx < (order.items as any[]).length - 1 ? '1px solid #e2e8f0' : 'none',
                      display: 'flex',
                      gap: 12,
                      alignItems: 'flex-start',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>
                        {item.productTitleSnapshot || 'Product'}
                      </div>
                      {!isStandard && (
                        <div
                          style={{ fontSize: 11, color: '#4f46e5', fontWeight: 600, marginTop: 2 }}
                        >
                          {variantTitle}
                        </div>
                      )}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                        {attrs.color && (
                          <span
                            style={{
                              fontSize: 10,
                              background: '#e0e7ff',
                              color: '#3730a3',
                              borderRadius: 99,
                              padding: '2px 8px',
                              fontWeight: 600,
                            }}
                          >
                            Color: {attrs.color}
                          </span>
                        )}
                        {(attrs.size || attrs.sizes) && (
                          <span
                            style={{
                              fontSize: 10,
                              background: '#f0fdf4',
                              color: '#15803d',
                              borderRadius: 99,
                              padding: '2px 8px',
                              fontWeight: 600,
                            }}
                          >
                            Size: {attrs.size || attrs.sizes}
                          </span>
                        )}
                        {Object.entries(attrs)
                          .filter(([k]) => k !== 'color' && k !== 'size' && k !== 'sizes')
                          .map(([k, v]) => (
                            <span
                              key={k}
                              style={{
                                fontSize: 10,
                                background: '#f8fafc',
                                color: '#475569',
                                borderRadius: 99,
                                padding: '2px 8px',
                                fontWeight: 600,
                              }}
                            >
                              {k}: {v}
                            </span>
                          ))}
                      </div>
                      {(item.variant?.sku || item.variant?.upc) && (
                        <div
                          style={{
                            fontSize: 10,
                            fontFamily: 'monospace',
                            color: '#94a3b8',
                            marginTop: 3,
                          }}
                        >
                          {item.variant.sku && `SKU: ${item.variant.sku}`}
                          {item.variant.sku && item.variant.upc && ' · '}
                          {item.variant.upc && `UPC: ${item.variant.upc}`}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#1e293b' }}>
                        × {item.quantity}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {(item.priceAtPurchase || 0).toLocaleString()} EGP ea
                      </div>
                      {item.status && (
                        <div
                          style={{
                            fontSize: 9,
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            marginTop: 3,
                            color:
                              item.status === 'DELIVERED'
                                ? '#059669'
                                : item.status === 'SHIPPED'
                                  ? '#0284c7'
                                  : item.status === 'CANCELLED'
                                    ? '#dc2626'
                                    : '#d97706',
                          }}
                        >
                          {item.status.replace(/_/g, ' ')}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <form onSubmit={onSubmit}>
          <div className="form-group">
            <label className="form-label">Status</label>
            <select
              className="form-input role-select"
              value={status}
              onChange={e => setStatus(e.target.value as OrderStatusValue)}
            >
              {ADMIN_ORDER_STATUSES.map(s => (
                <option key={s} value={s}>
                  {s.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="form-group">
              <label className="form-label">Full name</label>
              <input
                className="form-input"
                value={shipping.fullName || ''}
                onChange={e => setShipping({ ...shipping, fullName: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input
                className="form-input"
                value={shipping.phone || ''}
                onChange={e => setShipping({ ...shipping, phone: e.target.value })}
              />
            </div>
            <div className="form-group" style={{ gridColumn: 'span 2' }}>
              <label className="form-label">Street</label>
              <input
                className="form-input"
                value={shipping.street || ''}
                onChange={e => setShipping({ ...shipping, street: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">City</label>
              <input
                className="form-input"
                value={shipping.city || ''}
                onChange={e => setShipping({ ...shipping, city: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Governorate</label>
              <input
                className="form-input"
                value={shipping.governorate || ''}
                onChange={e => setShipping({ ...shipping, governorate: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Postal code</label>
              <input
                className="form-input"
                value={shipping.postalCode || ''}
                onChange={e => setShipping({ ...shipping, postalCode: e.target.value })}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Email (guest)</label>
              <input
                type="email"
                className="form-input"
                value={shipping.email || ''}
                onChange={e => setShipping({ ...shipping, email: e.target.value })}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Order notes</label>
            <textarea
              rows={3}
              className="form-input"
              value={orderNotes}
              onChange={e => setOrderNotes(e.target.value)}
              style={{ resize: 'vertical' }}
            />
          </div>

          <label className="flex items-center gap-2 mb-4 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={giftWrapping}
              onChange={e => setGiftWrapping(e.target.checked)}
            />
            Gift wrapping
          </label>

          <button type="submit" disabled={submitting} className="btn-primary">
            {submitting ? 'Saving...' : 'Save changes'}
          </button>
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
        </form>
      </div>
    </div>
  );
}

interface ProductsTabProps {
  data: DashboardData;
  onChanged: () => Promise<void>;
}

function ProductsTab({ data, onChanged }: ProductsTabProps) {
  const { confirm } = useConfirm();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft'>('all');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'all' | 'in' | 'out' | 'low'>('all');
  const [selectedProduct, setSelectedProduct] = useState<any>(null);

  const products = data?.products || [];
  const q = search.trim().toLowerCase();
  const filtered = products.filter(p => {
    if (categoryFilter !== 'all' && p.category?.id !== categoryFilter) return false;
    if (statusFilter === 'active' && !p.published) return false;
    if (statusFilter === 'draft' && p.published) return false;
    const stock = (p.variants || []).reduce((a, b) => a + (b.stockCount || 0), 0);
    if (stockFilter === 'in' && stock <= 0) return false;
    if (stockFilter === 'out' && stock !== 0) return false;
    if (stockFilter === 'low' && (stock === 0 || stock > 5)) return false;
    if (!q) return true;
    return `${p.title || ''} ${p.id || ''} ${p.category?.name || ''} ${p.seller?.storeName || ''}`
      .toLowerCase()
      .includes(q);
  });

  const visibleSelected = filtered.filter(p => selected.has(p.id));
  const allShownSelected = filtered.length > 0 && visibleSelected.length === filtered.length;
  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected(allShownSelected ? new Set() : new Set(filtered.map(p => p.id)));

  const runBulk = async (action: 'delete' | 'publish' | 'unpublish') => {
    const ids = visibleSelected.map(p => p.id);
    if (!ids.length) return;
    if (action === 'delete') {
      const ok = await confirm({
        title: `Delete ${ids.length} product${ids.length === 1 ? '' : 's'}?`,
        message:
          "They will be removed from the shop and from the sellers' product lists. Past orders are kept.",
        type: 'danger',
      });
      if (!ok) return;
    }
    setBulkBusy(true);
    setBulkMsg(null);
    try {
      const res = await csrfFetch('/api/admin/products/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, action }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBulkMsg(d.error || 'Action failed.');
        return;
      }
      const verb =
        action === 'delete' ? 'deleted' : action === 'publish' ? 'published' : 'set to draft';
      setBulkMsg(
        `${d.changed} ${verb}` +
          (d.skipped ? ` — ${d.skipped} not published (they need a photo and a price)` : '')
      );
      setSelected(new Set());
      await onChanged();
    } catch (err) {
      setBulkMsg((err as Error).message);
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div className="card-title">All Products</div>
        <span className="text-[11px] text-slate-400">
          {filtered.length} / {products.length}
        </span>
      </div>
      <div className="flex flex-col md:flex-row md:items-center gap-3 mb-3">
        <div className="relative flex-1">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search products by name, store, category or ID…"
            className="w-full pl-8 pr-7 py-1.5 rounded-md border border-slate-200 bg-white text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 px-1"
            >
              ×
            </button>
          )}
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value as typeof statusFilter)}
          aria-label="Status"
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        >
          <option value="all">Active &amp; draft</option>
          <option value="active">Active only</option>
          <option value="draft">Drafts only</option>
        </select>
        <select
          value={categoryFilter}
          onChange={e => setCategoryFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        >
          <option value="all">All categories</option>
          {data?.categories?.map((c: Category) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={stockFilter}
          onChange={e => setStockFilter(e.target.value as typeof stockFilter)}
          className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-[#534AB7]"
        >
          <option value="all">All stock</option>
          <option value="in">In stock</option>
          <option value="low">Low (≤5)</option>
          <option value="out">Out of stock</option>
        </select>
      </div>
      {(visibleSelected.length > 0 || bulkMsg) && (
        <div className="flex flex-wrap items-center gap-2 mb-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[12px]">
          {visibleSelected.length > 0 && (
            <>
              <span className="font-semibold">{visibleSelected.length} selected</span>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulk('publish')}
                className="rounded-md bg-emerald-600 text-white px-3 py-1 font-semibold disabled:opacity-50"
              >
                Publish
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulk('unpublish')}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 font-semibold disabled:opacity-50"
              >
                Set to draft
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => runBulk('delete')}
                className="rounded-md bg-red-600 text-white px-3 py-1 font-semibold disabled:opacity-50"
              >
                Delete
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setSelected(new Set())}
                className="text-slate-500 underline"
              >
                Clear
              </button>
            </>
          )}
          {bulkMsg && <span className="text-slate-600">{bulkBusy ? 'Working…' : bulkMsg}</span>}
        </div>
      )}
      <div
        className="row-item"
        style={{ fontSize: '10px', color: '#94a3b8', fontWeight: 600, textTransform: 'uppercase' }}
      >
        <div style={{ width: 28 }} onClick={e => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={allShownSelected}
            onChange={toggleAll}
            aria-label="Select all shown products"
          />
        </div>
        <div style={{ width: 40 }} />
        <div style={{ flex: 1 }}>Title / Category</div>
        <div style={{ width: 160 }}>Seller</div>
        <div style={{ width: 90, textAlign: 'right' }}>Price</div>
        <div style={{ width: 80, textAlign: 'right' }}>Stock</div>
        <div style={{ width: 40 }} />
      </div>
      {filtered.map(p => {
        const stock = (p.variants || []).reduce((a, b) => a + (b.stockCount || 0), 0);
        const img = p.images?.find(i => i.isPrimary)?.url || p.images?.[0]?.url || '';
        return (
          <div
            key={p.id}
            className="row-item cursor-pointer hover:bg-slate-50 transition-colors"
            onClick={() => setSelectedProduct(p)}
          >
            <div style={{ width: 28 }} onClick={e => e.stopPropagation()}>
              <input
                type="checkbox"
                checked={selected.has(p.id)}
                onChange={() => toggle(p.id)}
                aria-label={`Select ${p.title}`}
              />
            </div>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 6,
                overflow: 'hidden',
                background: '#f1f5f9',
                flexShrink: 0,
              }}
            >
              {img ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={img}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : null}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                style={{
                  fontSize: '12px',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {p.title}
              </div>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                <span
                  className={
                    p.published
                      ? 'mr-1.5 rounded bg-emerald-50 px-1.5 py-px text-[10px] font-semibold text-emerald-700'
                      : 'mr-1.5 rounded bg-amber-50 px-1.5 py-px text-[10px] font-semibold text-amber-700'
                  }
                >
                  {p.published ? 'Active' : 'Draft'}
                </span>
                {p.category?.name || '—'}
              </div>
            </div>
            <div
              style={{
                width: 160,
                fontSize: '11px',
                color: '#64748b',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {p.seller?.storeName || '—'}
            </div>
            <div style={{ width: 90, textAlign: 'right', fontSize: '12px', fontWeight: 600 }}>
              {p.basePrice?.toLocaleString()} EGP
            </div>
            <div
              style={{
                width: 80,
                textAlign: 'right',
                fontSize: '11px',
                fontWeight: 600,
                color: stock === 0 ? '#ef4444' : stock <= 5 ? '#f59e0b' : '#64748b',
              }}
            >
              {stock}
            </div>
            {/* Admins and co-admins edit with the same form sellers use. */}
            <a
              href={`/seller-hub/products/${p.id}`}
              onClick={e => e.stopPropagation()}
              title="Edit product"
              aria-label={`Edit ${p.title}`}
              style={{
                width: 40,
                textAlign: 'center',
                fontSize: '15px',
                textDecoration: 'none',
                lineHeight: '28px',
              }}
            >
              ⚙️
            </a>
          </div>
        );
      })}
      {filtered.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-400">
          {q || categoryFilter !== 'all' || stockFilter !== 'all'
            ? 'No products match the current filters.'
            : 'No products yet.'}
        </div>
      )}

      {selectedProduct && (
        <ProductDetailsModal product={selectedProduct} onClose={() => setSelectedProduct(null)} />
      )}
    </div>
  );
}

interface ProductDetailsModalProps {
  product: any;
  onClose: () => void;
}

function ProductDetailsModal({ product, onClose }: ProductDetailsModalProps) {
  const stock = (product.variants || []).reduce((a: number, b: any) => a + (b.stockCount || 0), 0);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal-box"
        onClick={e => e.stopPropagation()}
        style={{ maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}
      >
        <div className="flex items-center justify-between border-b pb-3 mb-4">
          <div className="modal-title" style={{ margin: 0 }}>
            Product Insights
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 text-lg font-bold"
          >
            ×
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          {/* Images: download, or edit and save back (admins and co-admins). */}
          <ProductPhotoTools
            productId={product.id}
            title={product.title}
            images={product.images || []}
          />

          {/* Details */}
          <div className="space-y-4 text-left">
            <div>
              <div className="text-[10px] uppercase font-bold text-[#534AB7]">
                {product.category?.name || 'Uncategorized'}
              </div>
              <h3 className="text-lg font-bold text-slate-800 leading-tight mt-1">
                {product.title}
              </h3>
              <div className="text-xs text-slate-400 mt-0.5">ID: {product.id}</div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="bg-slate-50 p-2.5 rounded-xl border text-left">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Base Price</div>
                <div className="text-sm font-extrabold text-slate-800 mt-0.5">
                  {product.basePrice} EGP
                </div>
              </div>
              <div className="bg-slate-50 p-2.5 rounded-xl border text-left">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Total Stock</div>
                <div className="text-sm font-extrabold text-slate-800 mt-0.5">{stock} units</div>
              </div>
            </div>

            <div className="pt-2">
              <div className="text-[11px] text-slate-400 uppercase font-bold">Seller Store</div>
              <div className="text-xs font-bold text-slate-700 mt-0.5">
                {product.seller?.storeName || 'Unknown Store'}
              </div>
            </div>

            <div className="pt-2">
              <div className="text-[11px] text-slate-400 uppercase font-bold">Status</div>
              <div className="mt-1">
                {product.published ? (
                  <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] px-2.5 py-1 rounded-full font-bold uppercase">
                    Published
                  </span>
                ) : (
                  <span className="bg-slate-100 text-slate-600 border border-slate-200 text-[10px] px-2.5 py-1 rounded-full font-bold uppercase">
                    Draft
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Description */}
        <div className="border-t pt-4 mb-4 text-left">
          <div className="text-[11px] text-slate-400 uppercase font-bold mb-2">Description</div>
          <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 p-3 rounded-xl border whitespace-pre-wrap">
            {product.description || 'No description provided.'}
          </p>
        </div>

        {/* Variants List */}
        {product.variants && product.variants.length > 0 && (
          <div className="border-t pt-4 text-left">
            <div className="text-[11px] text-slate-400 uppercase font-bold mb-2">
              Product Variants ({product.variants.length})
            </div>
            <div className="border rounded-xl overflow-hidden bg-slate-50">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-100 border-b text-slate-500 font-bold uppercase text-[10px]">
                    <th className="p-2.5">Variant Title</th>
                    <th className="p-2.5">Attributes</th>
                    <th className="p-2.5 text-right">Price</th>
                    <th className="p-2.5 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {product.variants.map((v: any) => {
                    let attrs: Record<string, string> = {};
                    try {
                      attrs = JSON.parse(v.attributes || '{}');
                    } catch {}
                    return (
                      <tr key={v.id} className="hover:bg-white transition-colors">
                        <td className="p-2.5 font-semibold text-slate-700">{v.title}</td>
                        <td className="p-2.5 text-slate-500 font-medium">
                          {Object.entries(attrs)
                            .map(([key, val]) => `${key}: ${val}`)
                            .join(' / ') || '—'}
                        </td>
                        <td className="p-2.5 text-right font-bold text-slate-700">
                          {(v.price || product.basePrice).toLocaleString()} EGP
                        </td>
                        <td className="p-2.5 text-right font-bold text-slate-600">
                          {v.stockCount}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="border-t pt-4 mt-6 flex justify-end gap-2">
          <a
            href={`/seller-hub/products/${product.id}`}
            style={{
              padding: '8px 20px',
              fontSize: '12px',
              fontWeight: 600,
              border: '1px solid #cbd5e1',
              borderRadius: 8,
              color: '#334155',
              textDecoration: 'none',
            }}
          >
            ⚙️ Edit product
          </a>
          <button
            onClick={onClose}
            className="btn-primary"
            style={{ padding: '8px 24px', fontSize: '12px' }}
          >
            Close Details
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pure helper — defined outside any component to satisfy react-hooks/purity. */
function daysUntilDate(iso: string | null): number | null {
  if (!iso) return null;
  const diff = new Date(iso).getTime() - new Date().getTime();
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
}

interface PayoutsTabProps {
  data: DashboardData;
}

interface EscrowRow {
  sellerId: string;
  storeName: string;
  held: number;
  available: number;
  nextReleaseAt: string | null;
}

function PayoutsTab({ data }: PayoutsTabProps) {
  const [escrow, setEscrow] = React.useState<EscrowRow[]>([]);
  const [escrowLoading, setEscrowLoading] = React.useState(true);

  React.useEffect(() => {
    fetch('/api/admin/payouts/escrow')
      .then(r => r.json())
      .then(d => setEscrow(d.escrow ?? []))
      .catch(() => {})
      .finally(() => setEscrowLoading(false));
  }, []);

  // daysUntilDate is defined as a module-level pure function above

  return (
    <div className="space-y-6">
      {/* ── Escrow Breakdown (Task 6) ── */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">Seller Escrow Breakdown (14-day hold)</div>
          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
            Funds held until escrow window clears
          </div>
        </div>
        {escrowLoading && (
          <div className="py-4 space-y-3 px-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4">
                <div className="h-4 w-32 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-20 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-24 bg-slate-100 rounded animate-pulse" />
                <div className="flex-1 h-4 bg-slate-50 rounded animate-pulse" />
              </div>
            ))}
          </div>
        )}
        {!escrowLoading && escrow.length === 0 && (
          <div className="py-10 text-center text-xs text-slate-400">
            No escrow-held funds at this time.
          </div>
        )}
        {escrow.map(row => {
          const days = daysUntilDate(row.nextReleaseAt);
          return (
            <div key={row.sellerId} className="row-item flex-wrap gap-2">
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontSize: '12px', fontWeight: 600 }}>{row.storeName}</div>
                {row.nextReleaseAt && days !== null && (
                  <div style={{ fontSize: '11px', color: '#64748b' }}>
                    Next release in{' '}
                    <span style={{ fontWeight: 700, color: days <= 2 ? '#15803d' : '#0369a1' }}>
                      {days} day{days !== 1 ? 's' : ''}
                    </span>{' '}
                    ({new Date(row.nextReleaseAt).toLocaleDateString()})
                  </div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#f59e0b' }}>
                  {row.held.toLocaleString()} EGP in escrow
                </div>
                {row.available > 0 && (
                  <div style={{ fontSize: '11px', color: '#15803d' }}>
                    + {row.available.toLocaleString()} EGP mature
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Pending Payout Requests ── */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">Pending Payout Requests</div>
        </div>
        {data?.payouts?.map((p: Payout) => (
          <div key={p.id} className="row-item">
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '12px', fontWeight: 600 }}>{p.seller?.storeName}</div>
              <div style={{ fontSize: '11px', color: '#64748b' }}>
                {new Date(p.createdAt).toLocaleDateString()}
              </div>
            </div>
            <div style={{ fontSize: '14px', fontWeight: 600, marginRight: '20px' }}>
              {p.amount?.toLocaleString()} EGP
            </div>
            <button className="action-btn" style={{ borderColor: '#0F6E56', color: '#085041' }}>
              Release Payment
            </button>
          </div>
        ))}
        {!data?.payouts?.length && (
          <div className="py-10 text-center text-xs text-slate-400">
            No payout requests in queue.
          </div>
        )}
      </div>
    </div>
  );
}

interface AnalyticsTabProps {
  data: DashboardData;
}

function AnalyticsTab({ data }: AnalyticsTabProps) {
  // Real volume distribution from orders
  const orders = data?.orders || [];
  const totalOrders = orders.length || 1;
  const flashSaleOrders = orders.filter(o =>
    o.items?.some(i => {
      const variant = (i as { variant?: { product?: { flashSalePrice?: number | null } } }).variant;
      return variant?.product?.flashSalePrice != null;
    })
  ).length;
  const couponOrders = orders.filter(o => o.couponId != null).length;
  const flashPct = Math.round((flashSaleOrders / totalOrders) * 100);
  const couponPct = Math.round((couponOrders / totalOrders) * 100);
  const directPct = Math.max(0, 100 - flashPct - couponPct);

  // Real category aggregation from orders → variants → products → categories
  const categoryCounts = new Map<string, { name: string; units: number }>();
  for (const order of orders) {
    for (const item of order.items || []) {
      const variant = (
        item as {
          variant?: {
            product?: { category?: { id: string; name: string } | null; categoryId?: string };
          };
        }
      ).variant;
      const cat = variant?.product?.category;
      if (cat) {
        const existing = categoryCounts.get(cat.id);
        categoryCounts.set(cat.id, {
          name: cat.name,
          units: (existing?.units || 0) + (item.quantity || 0),
        });
      }
    }
  }
  const topCategories = Array.from(categoryCounts.values())
    .sort((a, b) => b.units - a.units)
    .slice(0, 5);

  return (
    <div className="grid grid-cols-2 gap-6">
      <div className="card">
        <div className="card-title mb-4">Volume Distribution</div>
        <div className="flex flex-col gap-4">
          <MetricBar label="Direct Sales" value={directPct} color="#534AB7" />
          <MetricBar label="Flash Sales" value={flashPct} color="#E24B4A" />
          <MetricBar label="Coupon Orders" value={couponPct} color="#1D9E75" />
        </div>
      </div>
      <div className="card">
        <div className="card-title mb-4">Top Categories</div>
        {topCategories.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">No order data yet.</div>
        ) : (
          topCategories.map(c => (
            <div
              key={c.name}
              className="flex justify-between items-center py-2 border-bottom border-slate-50"
            >
              <span className="text-xs text-slate-600">{c.name}</span>
              <span className="text-xs font-bold">{c.units} units</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

interface TaxonomyTabProps {
  data: DashboardData;
  currentType: 'category' | 'tag' | 'collection';
  onTypeChange: (type: 'category' | 'tag' | 'collection') => void;
  onNameChange: (name: string) => void;
  nameValue: string;
  onCreate: (e: React.FormEvent) => Promise<void>;
  onDelete: (type: 'category' | 'tag' | 'collection', id: string) => Promise<void>;
}

function TaxonomyTab({
  data,
  currentType,
  onTypeChange,
  onNameChange,
  nameValue,
  onCreate,
  onDelete,
}: TaxonomyTabProps) {
  const items =
    currentType === 'category'
      ? data.categories
      : currentType === 'tag'
        ? data.tags
        : data.collections;
  return (
    <div className="grid grid-cols-3 gap-6">
      <div className="card col-span-1">
        <div className="card-title mb-4">Add Taxonomy</div>
        <form onSubmit={onCreate} className="flex flex-col gap-4">
          <select
            value={currentType}
            onChange={e => onTypeChange(e.target.value as 'category' | 'tag' | 'collection')}
            className="input-tax bg-white"
          >
            <option value="category">Category</option>
            <option value="tag">Tag</option>
            <option value="collection">Collection</option>
          </select>
          <input
            required
            placeholder="Name"
            value={nameValue}
            onChange={e => onNameChange(e.target.value)}
            className="input-tax"
          />
          <button
            type="submit"
            className="action-btn bg-slate-900 text-white hover:bg-slate-800 py-2 border-none"
          >
            Create Entry
          </button>
        </form>
      </div>
      <div className="card col-span-2">
        <div className="card-title mb-4">
          Existing {currentType === 'category' ? 'categories' : currentType + 's'}
        </div>
        <div className="flex flex-col gap-1">
          {items?.map((item: Category | Tag | Collection) => (
            <div key={item.id} className="row-item">
              <div className="flex-1 text-xs font-medium">{item.name}</div>
              <div className="text-[10px] text-slate-400 mr-4">slug: {item.slug}</div>
              <button
                onClick={() => onDelete(currentType, item.id)}
                className="text-red-400 hover:text-red-600"
              >
                ✕
              </button>
            </div>
          ))}
          {!items?.length && (
            <div className="py-10 text-center text-xs text-slate-400">Empty set.</div>
          )}
        </div>
      </div>
    </div>
  );
}

// Legacy `SettingsTab` removed — its replacement lives in `_components/SettingsTab.tsx`
// and renders the typed catalog from `lib/admin-settings-registry.ts`. Keeping
// the prop interface around for now in case other tabs in this file still
// reference `data.systemSettings`.
interface SettingsTabProps {
  data: DashboardData;
}

function _LegacySettingsTab({ data }: SettingsTabProps) {
  return (
    <div className="card max-w-xl">
      <div className="card-title mb-6">Global Platform Settings</div>
      {data?.systemSettings?.map((s: SystemSettings) => (
        <div key={s.key} className="mb-6 p-4 bg-slate-50 rounded-lg border border-slate-100">
          <div className="flex justify-between items-center mb-1">
            <span className="text-[11px] font-bold text-slate-400 uppercase">{s.key}</span>
            <span className="text-[10px] text-slate-300">
              Updated {new Date(s.updatedAt).toLocaleDateString()}
            </span>
          </div>
          <div className="flex gap-4 items-center">
            <input defaultValue={s.value} className="input-tax flex-1" />
            <button className="action-btn bg-white">Save</button>
          </div>
          <div className="text-[11px] text-slate-500 mt-2">{s.description}</div>
        </div>
      ))}
      {!data?.systemSettings?.length && (
        <div className="py-10 text-center text-xs text-slate-400">
          No settings found. Seed data to initialize.
        </div>
      )}
    </div>
  );
}

interface MetricBarProps {
  label: string;
  value: number;
  color: string;
}

function MetricBar({ label, value, color }: MetricBarProps) {
  return (
    <div>
      <div className="flex justify-between text-[11px] mb-1">
        <span>{label}</span>
        <span className="font-bold">{value}%</span>
      </div>
      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
        <div className="h-full" style={{ width: `${value}%`, background: color }}></div>
      </div>
    </div>
  );
}

// SVGs matched from mockup
function OverviewIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity=".9" />
      <rect x="9" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity=".6" />
      <rect x="1" y="9" width="6" height="6" rx="1.5" fill="currentColor" opacity=".6" />
      <rect x="9" y="9" width="6" height="6" rx="1.5" fill="currentColor" opacity=".3" />
    </svg>
  );
}
function SellersIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <circle
        cx="6"
        cy="5"
        r="3"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <path
        d="M1 14c0-2.8 2.2-5 5-5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".6"
      />
      <path
        d="M11 9l1.5 1.5L15 8"
        stroke="currentColor"
        strokeWidth="1.3"
        fill="none"
        opacity=".8"
      />
    </svg>
  );
}
function UsersIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <circle
        cx="5"
        cy="5"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.1"
        fill="none"
        opacity=".6"
      />
      <circle
        cx="11"
        cy="5"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.1"
        fill="none"
        opacity=".6"
      />
      <path
        d="M1 14c0-2.5 1.8-4 4-4M7 14c0-2.5 1.8-4 4-4s4 1.5 4 4"
        stroke="currentColor"
        strokeWidth="1.1"
        fill="none"
        opacity=".5"
      />
    </svg>
  );
}
function OrdersIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect
        x="2"
        y="1"
        width="12"
        height="14"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <rect x="5" y="5" width="6" height="1" rx=".5" fill="currentColor" opacity=".5" />
      <rect x="5" y="8" width="4" height="1" rx=".5" fill="currentColor" opacity=".4" />
    </svg>
  );
}
function ProductsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 5l6-3 6 3-6 3-6-3z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <path
        d="M2 5v6l6 3M14 5v6l-6 3"
        stroke="currentColor"
        strokeWidth="1.1"
        fill="none"
        opacity=".6"
      />
    </svg>
  );
}
function PayoutsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="4" width="14" height="9" rx="2" fill="currentColor" opacity=".5" />
      <rect x="1" y="4" width="14" height="3" rx="1" fill="currentColor" opacity=".7" />
      <circle cx="11.5" cy="9.5" r="1.5" fill="#7F77DD" />
    </svg>
  );
}
function AnalyticsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <polyline
        points="1,12 5,7 8,10 11,4 15,8"
        stroke="currentColor"
        strokeWidth="1.3"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}
function ModerationIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect
        x="2"
        y="2"
        width="12"
        height="12"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".6"
      />
      <path d="M5 8l2 2 4-4" stroke="currentColor" strokeWidth="1.3" fill="none" opacity=".8" />
    </svg>
  );
}
function SettingsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <circle
        cx="8"
        cy="8"
        r="2.5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <path
        d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.5 1.5M11.5 11.5L13 13M3 13l1.5-1.5M11.5 4.5L13 3"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        fill="none"
        opacity=".5"
      />
    </svg>
  );
}

// ─── New tab icons ──────────────────────────────────────────────────────────
function DocIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M3 1h7l3 3v11H3V1z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <path d="M10 1v3h3" stroke="currentColor" strokeWidth="1.2" fill="none" opacity=".6" />
      <path d="M5 7h6M5 9h6M5 11h4" stroke="currentColor" strokeWidth="1.2" opacity=".5" />
    </svg>
  );
}
function ReviewIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M8 2l1.5 4.5H14l-3.5 2.7L12 14l-4-3-4 3 1.5-4.8L2 6.5h4.5L8 2z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}
function MarketingIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M3 6l9-4v12L3 10V6z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <path d="M3 6v4M5 10v3" stroke="currentColor" strokeWidth="1.2" opacity=".5" />
    </svg>
  );
}
function SupportIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 3h12v8H8l-3 3v-3H2V3z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <circle cx="5" cy="7" r="0.6" fill="currentColor" opacity=".6" />
      <circle cx="8" cy="7" r="0.6" fill="currentColor" opacity=".6" />
      <circle cx="11" cy="7" r="0.6" fill="currentColor" opacity=".6" />
    </svg>
  );
}
function PluginIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M5 1v3H3v3h2v3M11 1v3h2v3h-2v3M5 10c0 1.5 1 3 3 3s3-1.5 3-3"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}
function WhatsAppIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="currentColor">
      <path d="M8 0c-4.4 0-8 3.6-8 8 0 1.5.4 2.9 1.2 4.1l-1.2 3.9 4-1.2C5.2 15.6 6.6 16 8 16c4.4 0 8-3.6 8-8s-3.6-8-8-8zm4.3 11.2c-.2.5-.9.9-1.4 1-.4.1-.9.2-2.5-.5-2.1-.8-3.5-3-3.6-3.1s-.8-1.1-.8-2.1c0-1 .5-1.5.7-1.7.2-.2.4-.3.6-.3h.4c.1 0 .3 0 .4.3.2.4.6 1.4.6 1.5 0 .1.1.3 0 .4-.1.2-.2.3-.3.4-.1.1-.3.3-.4.4-.1.1-.2.3-.1.4.2.4.8 1.4 1.7 2.2.9.8 1.7 1.1 1.9 1.2.2.1.3.1.5-.1.2-.2.7-.8.9-1.1.1-.2.3-.2.5-.1s1.3.6 1.5.7c.2.1.3.2.4.3.1.2 0 .8-.3 1.3z" />
    </svg>
  );
}
function PhoneIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect
        x="4"
        y="1.5"
        width="8"
        height="13"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.2"
        opacity=".7"
      />
      <path d="M7 12h2" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
    </svg>
  );
}
function WrenchIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M11 2a3 3 0 100 6 3 3 0 003-3l-2 2-2-1 1-2-1-1 1-1zM10 8L3 14l-1-1 6-7"
        stroke="currentColor"
        strokeWidth="1.1"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}

function TruckIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="4" width="9" height="7" rx="1" stroke="currentColor" strokeWidth="1.1" />
      <path d="M10 6h3l2 3v2h-5V6z" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="4" cy="12" r="1.2" stroke="currentColor" strokeWidth="1" />
      <circle cx="12" cy="12" r="1.2" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

function TrackerIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 13h12M4 10h2v3H4v-3zm4-5h2v8H8V5zm4-3h2v11h-2V2z"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}

function WebhooksIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 5h12M4 5v6a2 2 0 002 2h4a2 2 0 002-2V5"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
    </svg>
  );
}

function JobsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
      <path d="M8 2v3M8 11v3M2 8h3M11 8h3" stroke="currentColor" strokeWidth="1.2" opacity=".7" />
    </svg>
  );
}

function FlagsIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M3 1v14M3 3h10l-2 3 2 3H3"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}

function HealthIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <path
        d="M2 8h2l2-4 2 8 2-6 1 2h3"
        stroke="currentColor"
        strokeWidth="1.2"
        fill="none"
        opacity=".7"
      />
    </svg>
  );
}

function BannerIcon() {
  return (
    <svg className="nav-icon" viewBox="0 0 16 16" fill="none">
      <rect x="1" y="3" width="14" height="8" rx="1" stroke="currentColor" strokeWidth="1.1" />
      <path d="M4 7h8M4 9.5h5" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
      <path d="M3 13h4M9 13h4" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
    </svg>
  );
}

interface EditUserModalProps {
  form: { id: string; name: string; email: string; role: Role };
  onChange: (form: { id: string; name: string; email: string; role: Role }) => void;
  onSubmit: (e: React.FormEvent) => Promise<void>;
  onClose: () => void;
  loading: boolean;
  error: string | null;
  isCoAdmin?: boolean;
}

function EditUserModal({
  form,
  onChange,
  onSubmit,
  onClose,
  loading,
  error,
  isCoAdmin,
}: EditUserModalProps) {
  const update = (field: keyof typeof form, val: string) =>
    onChange({ ...form, [field]: val } as typeof form);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>
        <div className="modal-title">Edit User Account</div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={onSubmit}>
          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input
              required
              className="form-input"
              placeholder="e.g. Ahmed Hassan"
              value={form.name}
              onChange={e => update('name', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              required
              type="email"
              className="form-input"
              placeholder="user@example.com"
              value={form.email}
              onChange={e => update('email', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Account Role</label>
            <select
              className="form-input role-select"
              value={form.role}
              onChange={e => update('role', e.target.value)}
            >
              <option value="BUYER">🛍️ Buyer (Customer)</option>
              <option value="SELLER">🏪 Seller (Merchant)</option>
              {!isCoAdmin && <option value="ADMIN">🛡️ Admin (Staff)</option>}
              <option value="CO_ADMIN">👥 Co-Admin (Limited Staff)</option>
              <option value="AFFILIATE">📢 Affiliate (Partner)</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface CreateUserModalProps {
  form: { name: string; email: string; password: string; role: Role; storeName: string };
  onChange: (form: {
    name: string;
    email: string;
    password: string;
    role: Role;
    storeName: string;
  }) => void;
  onSubmit: (e: React.FormEvent) => Promise<void>;
  onClose: () => void;
  loading: boolean;
  error: string | null;
  isCoAdmin?: boolean;
}

function CreateUserModal({
  form,
  onChange,
  onSubmit,
  onClose,
  loading,
  error,
  isCoAdmin,
}: CreateUserModalProps) {
  const update = (field: keyof typeof form, val: string) =>
    onChange({ ...form, [field]: val } as typeof form);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>
        <div className="modal-title">Create New Account</div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={onSubmit}>
          <div className="form-group">
            <label className="form-label">Full Name</label>
            <input
              required
              className="form-input"
              placeholder="e.g. Ahmed Hassan"
              value={form.name}
              onChange={e => update('name', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Email Address</label>
            <input
              required
              type="email"
              className="form-input"
              placeholder="user@example.com"
              value={form.email}
              onChange={e => update('email', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <input
              required
              type="password"
              className="form-input"
              placeholder="Min. 8 characters"
              minLength={8}
              value={form.password}
              onChange={e => update('password', e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label">Account Role</label>
            <select
              className="form-input role-select"
              value={form.role}
              onChange={e => update('role', e.target.value)}
            >
              <option value="BUYER">🛍️ Buyer (Customer)</option>
              <option value="SELLER">🏪 Seller (Merchant)</option>
              {!isCoAdmin && <option value="ADMIN">🛡️ Admin (Staff)</option>}
              <option value="CO_ADMIN">👥 Co-Admin (Limited Staff)</option>
              <option value="AFFILIATE">📢 Affiliate (Partner)</option>
            </select>
          </div>

          {form.role === 'SELLER' && (
            <div className="form-group">
              <label className="form-label">Store Name</label>
              <input
                className="form-input"
                placeholder="e.g. Ahmed's Electronics"
                value={form.storeName}
                onChange={e => update('storeName', e.target.value)}
              />
              <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: 4 }}>
                Leave blank to auto-generate from name
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={loading}>
              {loading
                ? 'Creating...'
                : `Create ${form.role === 'BUYER' ? 'Customer' : form.role === 'SELLER' ? 'Seller' : form.role === 'CO_ADMIN' ? 'Co-Admin' : 'Admin'} Account`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
