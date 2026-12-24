import { NavLink } from 'react-router'
import { cn } from '#app/utils/misc.tsx'
import { Icon, type IconName } from './ui/icon.tsx'

const tabs: Array<{ path: string; label: string; icon: IconName }> = [
	{ path: 'panels', label: 'Panels', icon: 'dashboard' },
	{ path: 'breakers', label: 'Breakers', icon: 'lightning-bolt' },
	{ path: 'fixtures', label: 'Fixtures', icon: 'sun' },
	{ path: 'rooms', label: 'Rooms', icon: 'home' },
]

/**
 * Bottom navigation between a user's panels, breakers, fixtures and rooms,
 * shown on small screens only. The root layout leaves room for it at the bottom.
 */
export function MobileTabBar({ username }: { username: string }) {
	return (
		<nav
			data-mobile-tab-bar
			aria-label="Sections"
			className="bg-background fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] sm:hidden print:hidden"
		>
			<ul className="grid grid-cols-4">
				{tabs.map((tab) => (
					<li key={tab.path}>
						<NavLink
							to={`/users/${username}/${tab.path}`}
							className={({ isActive }) =>
								cn(
									'flex flex-col items-center gap-1 py-2 text-xs font-medium',
									isActive ? 'text-primary' : 'text-muted-foreground',
								)
							}
						>
							<Icon name={tab.icon} size="md" />
							{tab.label}
						</NavLink>
					</li>
				))}
			</ul>
		</nav>
	)
}
