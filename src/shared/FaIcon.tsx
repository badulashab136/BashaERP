import {
  Activity, ChartPie, ArrowDown, ArrowLeftRight, ArrowUp, ArrowUpDown, BookOpen, BookUser, Landmark, Barcode, Bell, BarChart3,
  Calculator, Calendar, CalendarDays, Check, ChevronRight, CircleAlert, CircleCheck, CircleHelp, CircleMinus, CirclePlus,
  CircleUser, ClipboardCheck, ClipboardList, Clock, CloudUpload, Coins, CreditCard, Database, Download, Droplets, Eye,
  File, FileOutput, FileSpreadsheet, FileText, FolderOpen, HandCoins, History, Image, Info, Link, List, ListChecks, Maximize2,
  MessageSquare, Package, PackageOpen, Paperclip, Pencil, Percent, Plus, Printer, ReceiptText, RefreshCw, Save, Scale, Search,
  Settings, ShieldCheck, StickyNote, Tag, Tags, TrendingUp, Trash2, Truck, Umbrella, Undo2, Upload, User, UserCheck, Users,
  Wallet, Warehouse, X, IdCard, Layers, Mail, MessageCircle, ShoppingCart, type LucideIcon,
} from 'lucide-react';
import type { SVGProps } from 'react';
import './icons.css';

// Maps every icon name the pages use (FontAwesome names) to a lucide icon.
const ICONS: Record<string, LucideIcon> = {
  activity: Activity, 'arrow-down': ArrowDown, 'arrow-up': ArrowUp, 'angle-right': ChevronRight, 'chevron-right': ChevronRight,
  'arrow-left-right': ArrowLeftRight, 'exchange-alt': ArrowLeftRight, 'sort': ArrowUpDown, 'book': BookOpen, 'book-open': BookOpen,
  'address-book': BookUser, 'university': Landmark, barcode: Barcode, bell: Bell, 'chart-bar': BarChart3, 'balance-scale': Scale,
  calculator: Calculator, calendar: Calendar, 'calendar-alt': CalendarDays, check: Check, 'check-circle': CircleCheck,
  'clipboard-check': ClipboardCheck, 'clipboard-list': ClipboardList, clock: Clock, 'cloud-upload-alt': CloudUpload, coins: Coins,
  cogs: Settings, cog: Settings, 'comment-alt': MessageSquare, 'credit-card': CreditCard, database: Database, download: Download,
  droplets: Droplets, water: Droplets, eye: Eye, file: File, 'file-alt': FileText, 'file-csv': FileSpreadsheet,
  'file-excel': FileSpreadsheet, 'file-export': FileOutput, 'file-image': Image, 'file-invoice': ReceiptText,
  'file-invoice-dollar': ReceiptText, 'file-pdf': FileText, 'file-upload': Upload, 'file-word': FileText, 'folder-open': FolderOpen,
  'hand-holding-usd': HandCoins, history: History, info: Info, 'info-circle': Info, link: Link, list: List, 'tasks': ListChecks,
  'expand-alt': Maximize2, 'exclamation-circle': CircleAlert, 'exclamation-triangle': CircleAlert, 'minus-circle': CircleMinus,
  'plus-circle': CirclePlus, pen: Pencil, percent: Percent, plus: Plus, print: Printer, 'receipt': ReceiptText,
  sync: RefreshCw, 'sync-alt': RefreshCw, save: Save, 'shield-alt': ShieldCheck, box: Package, 'box-open': PackageOpen,
  paperclip: Paperclip, search: Search, 'sticky-note': StickyNote, tag: Tag, tags: Tags, 'chart-line': TrendingUp,
  trash: Trash2, 'trash-alt': Trash2, truck: Truck, umbrella: Umbrella, undo: Undo2, times: X, 'user-circle': CircleUser,
  user: User, 'user-check': UserCheck, users: Users, wallet: Wallet, warehouse: Warehouse, 
  'chart-pie': ChartPie, 'arrow-circle-up': ArrowUp, 
  'list-checks': ListChecks, 'package': Package, 'user-round': User,
  'circle': CircleHelp,
  'id-badge': IdCard, layers: Layers, calc: Calculator, pdf: FileText, mail: Mail, whatsapp: MessageCircle, cart: ShoppingCart,
  invoice: ReceiptText,
};

/**
 * Renders a lucide icon for a page icon name. Accepts 'fa-name', 'fas fa-name' or 'name'.
 * Unknown names fall back to a help icon so nothing renders blank.
 */
export function FaIcon({ name, className, ...rest }: { name: string } & SVGProps<SVGSVGElement>) {
  const key = name.trim().replace(/^fa[slrb]?\s+/, '').replace(/^fa-/, '');
  const kebab = key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const Icon = ICONS[key] ?? ICONS[kebab] ?? CircleHelp;
  return <Icon className={className ? `fa-icon ${className}` : 'fa-icon'} aria-hidden="true" focusable="false" {...rest} />;
}
