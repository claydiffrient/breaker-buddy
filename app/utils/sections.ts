import { type IconName } from '#app/components/ui/icon.tsx'

/** The main lists, linked from the header and the mobile tab bar. */
export const SECTIONS: Array<{ path: string; label: string; icon: IconName }> =
	[
		{ path: 'panels', label: 'Panels', icon: 'dashboard' },
		{ path: 'breakers', label: 'Breakers', icon: 'lightning-bolt' },
		{ path: 'fixtures', label: 'Fixtures', icon: 'sun' },
		{ path: 'rooms', label: 'Rooms', icon: 'home' },
	]
