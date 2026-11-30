import {
  BarChart3, Beaker, Clock, Factory, Home, Package,
  ScrollText, ShoppingCart, Sparkles, TrendingUp, Truck, Upload, Users, type LucideIcon,
} from 'lucide-react'

type Item = { to: string; label: string; icon: LucideIcon; adminOnly?: boolean }
type Group = { heading: string; items: Item[] }

/**
 * Grouping is what makes the naming legible. "To make", "Make" and "Made" sat
 * beside each other in a flat bar and nobody could tell them apart; under a
 * heading they explain themselves.
 */
export const GROUPS: Group[] = [
  { heading: 'Today', items: [{ to: '/', label: 'Dashboard', icon: Home }] },
  { heading: 'Orders', items: [
    { to: '/orders', label: 'Orders', icon: Package },
    { to: '/freight', label: 'Freight', icon: Truck },
    { to: '/upload', label: 'Scan an order', icon: Upload },
  ] },
  { heading: 'Manufacturing', items: [
    { to: '/to-manufacture', label: 'To manufacture', icon: Beaker },
    { to: '/manufacturing', label: 'Record manufacturing', icon: Factory },
    { to: '/manufacturing-log', label: 'Manufacturing log', icon: ScrollText },
  ] },
  { heading: 'Warehouse', items: [
    { to: '/stock', label: 'Live stock', icon: BarChart3 },
    { to: '/shifts', label: 'Shifts', icon: Clock },
    { to: '/kestrel-home', label: 'Kestrel Home', icon: Sparkles },
  ] },
  { heading: 'Office', items: [
    { to: '/reports', label: 'Reports', icon: TrendingUp, adminOnly: true },
    { to: '/sales', label: 'Sales', icon: ShoppingCart, adminOnly: true },
    { to: '/admin', label: 'Admin settings', icon: Users, adminOnly: true },
  ] },
]
