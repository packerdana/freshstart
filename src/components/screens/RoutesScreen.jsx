import { useState } from 'react';
import { Plus, Edit2, Trash2, Check, BarChart3 } from 'lucide-react';
import useRouteStore from '../../stores/routeStore';
import useAuthStore from '../../stores/authStore';
import Card from '../shared/Card';
import Button from '../shared/Button';
import AddRouteFlow from '../shared/AddRouteFlow';
import EditRouteModal from '../shared/EditRouteModal';
import DeleteRouteDialog from '../shared/DeleteRouteDialog';
import RouteStatsScreen from './RouteStatsScreen';

export default function RoutesScreen() {
  const { routes, currentRouteId, todayInputs, updateRoute, switchToRoute, routeStarted, loadUserRoutes } = useRouteStore();
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [selectedRoute, setSelectedRoute] = useState(null);
  const [routeToDelete, setRouteToDelete] = useState(null);
  // Per-route Stats panel (checklist item 102, Build 1): local
  // state only. Opening a route's stats never switches the active
  // route and never touches the day in progress.
  const [statsRoute, setStatsRoute] = useState(null);

  const routesList = Object.values(routes);

  const authEmail = useAuthStore((s) => s.user?.email || '—');
  const authUserId = useAuthStore((s) => s.user?.id || null);
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const supabaseHost = supabaseUrl ? (() => { try { return new URL(supabaseUrl).host; } catch { return supabaseUrl; } })() : 'MISSING';

  const testSupabaseRest = async () => {
    try {
      if (!supabaseUrl) {
        alert('VITE_SUPABASE_URL is missing in this build.');
        return;
      }

      const url = new URL('/rest/v1/routes?select=id,user_id,route_number&limit=5', supabaseUrl);

      // If auth is working, supabase-js should have stored an access token.
      // Grab it directly so we can test REST with the same token.
      let token = null;
      try {
        const raw = localStorage.getItem('routewise-auth');
        if (raw) {
          const parsed = JSON.parse(raw);
          token = parsed?.access_token || parsed?.currentSession?.access_token || parsed?.session?.access_token || null;
        }
      } catch {}

      const res = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
          Authorization: token ? `Bearer ${token}` : '',
        },
      });

      const text = await res.text();
      alert(`REST status: ${res.status}\n\n${text.slice(0, 800)}`);
    } catch (e) {
      alert(`REST test failed: ${e?.message || String(e)}`);
    }
  };

  const handleUpdateRoute = async (routeId, updates) => {
    await updateRoute(routeId, updates);
  };

  const handleEditClick = (route) => {
    setSelectedRoute(route);
    setIsEditModalOpen(true);
  };

  // Deleting a route opens the shared in-app confirmation
  // (checklist item 51). The old flow armed this button for 3
  // seconds and then asked through a native prompt dialog, and
  // either gate could fail without a word; the dialog states
  // the cost, the guard refusals, and the type-the-number check
  // in the open, and the delete runs only from its confirm.
  const handleDeleteClick = (route) => {
    setRouteToDelete(route);
  };

  const handleRouteSelect = (routeId) => {
    if (!routeId || routeId === currentRouteId) return;
    // Build .110 (checklist item 123): the same refusal as the
    // Office tab's route picker. A day in progress belongs to
    // the route it started on; switching here mid-day retagged
    // the day's records onto the new route.
    if (routeStarted) {
      alert("You can't switch routes while a day is in progress. Today belongs to the route it started on. End Tour or Cancel Route first, then switch.");
      return;
    }
    const route = routes?.[routeId] || routesList.find((r) => r?.id === routeId) || null;
    const rn = route?.routeNumber || route?.route_number || '—';
    if (window.confirm(`Are you sure you want to switch to Route ${rn}?`)) {
      switchToRoute(routeId);
    }
  };

  if (statsRoute) {
    return (
      <RouteStatsScreen
        route={statsRoute}
        onBack={() => setStatsRoute(null)}
        todayInputs={statsRoute?.id === currentRouteId ? todayInputs : null}
        isCurrentRoute={statsRoute?.id === currentRouteId}
      />
    );
  }

  return (
    <div className="p-4 max-w-4xl mx-auto pb-20">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">My Routes</h1>
          <p className="text-gray-600 mt-1">Manage your delivery routes</p>
        </div>
        <Button onClick={() => setIsCreateModalOpen(true)}>
          <Plus size={20} />
          <span>New Route</span>
        </Button>
      </div>

      {routesList.length === 0 ? (
        <Card className="text-center py-12">
          <div className="mx-auto max-w-md text-left text-xs text-gray-500 mb-4 bg-gray-50 border border-gray-200 rounded-lg p-3">
            <p><span className="font-semibold">Signed in:</span> {authEmail}</p>
            <p className="break-all"><span className="font-semibold">User ID:</span> {authUserId || '—'}</p>
            <p className="break-all"><span className="font-semibold">Supabase:</span> {supabaseHost}</p>
            <Button
              variant="secondary"
              className="w-full mt-2"
              onClick={async () => {
                try {
                  await loadUserRoutes(authUserId);
                } catch (e) {
                  alert(e?.message || String(e));
                }
              }}
            >
              Reload routes
            </Button>

            <Button
              variant="secondary"
              className="w-full mt-2"
              onClick={testSupabaseRest}
            >
              Test Supabase REST
            </Button>
          </div>
          <div className="text-gray-400 mb-4">
            <Plus size={48} className="mx-auto opacity-50" />
          </div>
          <h3 className="text-lg font-semibold text-gray-700 mb-2">No routes yet</h3>
          <p className="text-gray-600 mb-6">Create your first route to get started</p>
          <Button onClick={() => setIsCreateModalOpen(true)}>
            <Plus size={20} />
            <span>Create Route</span>
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {routesList.map((route) => (
            <Card key={route.id} className="hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between">
                <div
                  className="flex-1 cursor-pointer"
                  onClick={() => handleRouteSelect(route.id)}
                >
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="text-xl font-semibold text-gray-800">
                      Route {route.routeNumber}
                    </h3>
                    {currentRouteId === route.id && (
                      <span className="flex items-center gap-1 bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm font-medium">
                        <Check size={14} />
                        Active
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-4 text-sm">
                    <div>
                      <span className="text-gray-500">Type</span>
                      <p className="font-medium text-gray-700" style={{ textTransform: 'capitalize' }}>
                        {route.routeType || 'mixed'}
                      </p>
                    </div>
                    <div>
                      <span className="text-gray-500">Start Time</span>
                      <p className="font-medium text-gray-700">{route.startTime}</p>
                    </div>
                    <div>
                      <span className="text-gray-500">Tour Length</span>
                      <p className="font-medium text-gray-700">{route.tourLength}h</p>
                    </div>
                    <div>
                      <span className="text-gray-500">Lunch</span>
                      <p className="font-medium text-gray-700">{route.lunchDuration}m</p>
                    </div>
                    <div>
                      <span className="text-gray-500">Comfort</span>
                      <p className="font-medium text-gray-700">{route.comfortStopDuration}m</p>
                    </div>
                    <div>
                      <span className="text-gray-500">Stops</span>
                      <p className="font-medium text-gray-700">{route.stops ?? '—'}</p>
                    </div>
                  </div>
                </div>

                <div className="flex gap-2 ml-4">
                  <button
                    onClick={() => setStatsRoute(route)}
                    className="p-2 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                    title="Route stats"
                  >
                    <BarChart3 size={20} />
                  </button>
                  <button
                    onClick={() => handleEditClick(route)}
                    className="p-2 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    title="Edit route"
                  >
                    <Edit2 size={20} />
                  </button>
                  <button
                    onClick={() => handleDeleteClick(route)}
                    className="p-2 rounded-lg transition-colors text-gray-600 hover:text-red-600 hover:bg-red-50"
                    title="Delete route"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Adding a route runs the guided setup flow shared with
          first-login setup (checklist item 55), replacing the old
          CreateRouteModal form. */}
      <AddRouteFlow
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
      />

      <EditRouteModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setSelectedRoute(null);
        }}
        onUpdateRoute={handleUpdateRoute}
        route={selectedRoute}
      />

      {routeToDelete && (
        <DeleteRouteDialog
          route={routeToDelete}
          onClose={() => setRouteToDelete(null)}
        />
      )}
    </div>
  );
}
