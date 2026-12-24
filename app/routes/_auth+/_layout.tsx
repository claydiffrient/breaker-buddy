import { Outlet } from 'react-router'

/** Sign-in and account pages: one card in the middle of the page. */
export default function AuthLayout() {
	return (
		<div className="flex flex-1 flex-col items-center justify-center px-4 py-10">
			<div className="bg-card w-full max-w-md rounded-xl border p-6 sm:p-8">
				<Outlet />
			</div>
		</div>
	)
}
