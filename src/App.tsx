
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import Auth from "./Auth";
import styled from "@emotion/styled";
import { supabase } from "./supabase";

// -------------------- TYPES --------------------

type Todo = {
  id: string;
  label: string;
  checked: boolean;
  created_at: number;
  completed_at: number | null;
  claimedBy: string | null;
  claimedAt: number | null;
  claimedByName: string | null;
  list_id: string;
};

type ShoppingList = {
  id: string;
  name: string;
  household_id: string | null;
  created_by: string | null;
};

type Household = {
  id: string;
  name: string;
  owner_id: string;
};

type Filter = "all" | "active" | "completed";

type SupabaseUser = {
  id: string;
};

// -------------------- WEB PUSH HELPERS --------------------

const getVapidPublicKey = (): string => {
  return String(import.meta.env.VITE_VAPID_PUBLIC_KEY || "");
};

const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);

  return Uint8Array.from(
    [...rawData].map((character) => character.charCodeAt(0))
  );
};

// -------------------- DATE CONVERSION --------------------

const toTimestamp = (value: string | null): number | null => {
  if (!value) return null;
  return new Date(value).getTime();
};

// -------------------- SORTING --------------------

const sortTodos = (todos: Todo[]): Todo[] => {
  return [...todos].sort((a, b) => {
    if (a.checked !== b.checked) {
      return a.checked ? 1 : -1;
    }

    if (a.checked) {
      return (b.completed_at ?? 0) - (a.completed_at ?? 0);
    }

    return a.created_at - b.created_at;
  });
};

// -------------------- MAIN COMPONENT --------------------

const App: React.FC = () => {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [households, setHouseholds] = useState<Household[]>([]);

  const [selectedHouseholdId, setSelectedHouseholdId] = useState("");
  const [newHouseholdName, setNewHouseholdName] = useState("");
  const [householdManagerOpen, setHouseholdManagerOpen] = useState(false);
  const [householdCreating, setHouseholdCreating] = useState(false);

  const [selectedListId, setSelectedListId] = useState("");
  const [newListName, setNewListName] = useState("");

  const [listManagerOpen, setListManagerOpen] = useState(false);
  const [isRenamingList, setIsRenamingList] = useState(false);
  const [renameListName, setRenameListName] = useState("");

  const [menuOpen, setMenuOpen] = useState(false);

  const [input, setInput] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const [currentUser, setCurrentUser] =
    useState<SupabaseUser | null>(null);

  const [currentUserName, setCurrentUserName] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");
  const [notificationStatus, setNotificationStatus] = useState("");
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);

  const selectedHousehold = households.find(
    (household) => household.id === selectedHouseholdId
  );

  // A user can own only one household, regardless of membership elsewhere.
  const ownsHousehold = households.some(
    (household) => household.owner_id === currentUser?.id
  );

  // -------------------- AUTHENTICATION --------------------

  useEffect(() => {
    let mounted = true;

    const initializeAuth = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) throw sessionError;

        if (mounted) {
          setCurrentUser(session?.user ? { id: session.user.id } : null);
          setAuthLoading(false);
        }
      } catch (err) {
        console.error("Authentication error:", err);

        if (mounted) {
          setError("Unable to check your login session.");
          setAuthLoading(false);
        }
      }
    };

    initializeAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) {
        setCurrentUser(session?.user ? { id: session.user.id } : null);
        setAuthLoading(false);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // -------------------- LOAD PROFILE --------------------

  useEffect(() => {
    if (!currentUser) {
      setCurrentUserName("");
      return;
    }

    let mounted = true;

    const loadProfile = async () => {
      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("display_name")
        .eq("id", currentUser.id)
        .single();

      if (profileError) {
        console.error("Profile loading error:", profileError.message);

        if (mounted) {
          setCurrentUserName("User");
        }

        return;
      }

      if (mounted) {
        setCurrentUserName(data.display_name);
      }
    };

    loadProfile();

    return () => {
      mounted = false;
    };
  }, [currentUser]);

  // -------------------- CHECK PUSH SUBSCRIPTION --------------------

  useEffect(() => {
    if (!currentUser) {
      setNotificationsEnabled(false);
      setNotificationStatus("");
      return;
    }

    let mounted = true;

    const checkSubscription = async () => {
      try {
        if (
          !("serviceWorker" in navigator) ||
          !("PushManager" in window)
        ) {
          return;
        }

        const registration = await navigator.serviceWorker.ready;
        const subscription =
          await registration.pushManager.getSubscription();

        if (!subscription) {
          if (mounted) setNotificationsEnabled(false);
          return;
        }

        const { data, error: lookupError } = await supabase
          .from("push_subscriptions")
          .select("id")
          .eq("endpoint", subscription.endpoint)
          .eq("user_id", currentUser.id)
          .maybeSingle();

        if (lookupError) throw lookupError;

        if (mounted) {
          setNotificationsEnabled(!!data);
        }
      } catch (err) {
        console.error("Subscription check error:", err);

        if (mounted) {
          setNotificationsEnabled(false);
        }
      }
    };

    checkSubscription();

    return () => {
      mounted = false;
    };
  }, [currentUser]);

  // -------------------- LOAD HOUSEHOLDS --------------------

  const loadHouseholds = useCallback(async () => {
    const { data, error: householdError } = await supabase
      .from("households")
      .select("id, name, owner_id")
      .order("name", { ascending: true });

    if (householdError) {
      console.error("Household loading error:", householdError);
      setError(householdError.message);
      return;
    }

    const loadedHouseholds: Household[] = data || [];

    setHouseholds(loadedHouseholds);

    setSelectedHouseholdId((currentId) => {
      if (
        currentId &&
        loadedHouseholds.some((household) => household.id === currentId)
      ) {
        return currentId;
      }

      return "";
    });
  }, []);

  // -------------------- CREATE HOUSEHOLD --------------------

  const createHousehold = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    if (!currentUser) return;

    // Frontend protection. The database also enforces this rule.
    if (ownsHousehold) {
      setError(
        "You already own a household. You can join other households by invitation, but cannot create another one."
      );
      return;
    }

    const name = newHouseholdName.trim();

    if (!name) {
      setError("Enter a household name.");
      return;
    }

    if (name.length > 100) {
      setError("Household name cannot exceed 100 characters.");
      return;
    }

    setHouseholdCreating(true);
    setError("");

    try {
      const { data: householdId, error: createError } =
        await supabase.rpc("create_household", {
          p_name: name,
        });

      if (createError) throw createError;

      if (!householdId) {
        throw new Error("Household creation did not return an ID.");
      }

      await loadHouseholds();

      setSelectedHouseholdId(householdId);
      setNewHouseholdName("");
      setHouseholdManagerOpen(false);
      setListManagerOpen(false);
      setIsRenamingList(false);
      setSelectedListId("");
      setFilter("all");
      setError("");
    } catch (err) {
      console.error("Create household error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to create household."
      );
    } finally {
      setHouseholdCreating(false);
    }
  };

  // -------------------- LOAD SHOPPING LISTS --------------------

  const loadShoppingLists = useCallback(async () => {
    let query = supabase
      .from("shopping_lists")
      .select("id, name, household_id, created_by")
      .order("name", { ascending: true });

    if (selectedHouseholdId) {
      query = query.eq("household_id", selectedHouseholdId);
    } else {
      query = query.is("household_id", null);
    }

    const { data, error: listsError } = await query;

    if (listsError) {
      console.error("Shopping list loading error:", listsError);
      setError(listsError.message);
      return;
    }

    const lists: ShoppingList[] = data || [];

    setShoppingLists(lists);

    setSelectedListId((currentId) => {
      if (currentId && lists.some((list) => list.id === currentId)) {
        return currentId;
      }

      return (
        lists.find((list) => list.name === "General")?.id ||
        lists[0]?.id ||
        ""
      );
    });
  }, [selectedHouseholdId]);

  // -------------------- LOAD TODOS --------------------

  const loadTodos = useCallback(async () => {
    const { data, error: fetchError } = await supabase
      .from("todos")
      .select("*")
      .order("created_at", { ascending: true });

    if (fetchError) {
      console.error("Load error:", fetchError);
      setError(fetchError.message);
      return;
    }

    const mappedTodos: Todo[] = (data || []).map((todo: any) => ({
      id: todo.id,
      label: todo.label,
      checked: todo.checked,
      created_at: new Date(todo.created_at).getTime(),
      completed_at: toTimestamp(todo.completed_at),
      claimedBy: todo.claimed_by,
      claimedAt: toTimestamp(todo.claimed_at),
      claimedByName: todo.claimed_by_name ?? null,
      list_id: todo.list_id,
    }));

    setTodos(mappedTodos);
    setError("");
  }, []);

  // -------------------- INITIAL DATA LOAD --------------------

  useEffect(() => {
    if (!currentUser) {
      setHouseholds([]);
      setShoppingLists([]);
      setTodos([]);
      setSelectedHouseholdId("");
      setSelectedListId("");
      return;
    }

    let mounted = true;

    const initializeData = async () => {
      setLoading(true);

      await Promise.all([
        loadHouseholds(),
        loadTodos(),
      ]);

      if (mounted) {
        setLoading(false);
      }
    };

    initializeData();

    return () => {
      mounted = false;
    };
  }, [currentUser, loadHouseholds, loadTodos]);

  // -------------------- LOAD LISTS WHEN LOCATION CHANGES --------------------

  useEffect(() => {
    if (!currentUser) return;

    loadShoppingLists();
  }, [currentUser, selectedHouseholdId, loadShoppingLists]);

  // -------------------- REALTIME --------------------

  useEffect(() => {
    if (!currentUser) return;

    const channel = supabase
      .channel("shared-todo-changes")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "todos",
        },
        () => loadTodos()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "shopping_lists",
        },
        () => loadShoppingLists()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "households",
        },
        () => loadHouseholds()
      )
      .subscribe((status, err) => {
        console.log("Supabase Realtime status:", status);

        if (err) {
          console.error("Supabase Realtime error:", err);
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    currentUser,
    loadTodos,
    loadShoppingLists,
    loadHouseholds,
  ]);

  // -------------------- ENABLE NOTIFICATIONS --------------------

  const enableNotifications = async () => {
    if (!currentUser) return;

    setNotificationLoading(true);
    setNotificationStatus("");

    try {
      if (
        !("serviceWorker" in navigator) ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        throw new Error(
          "Push notifications are not supported by this browser."
        );
      }

      const vapidPublicKey = getVapidPublicKey();

      if (!vapidPublicKey) {
        throw new Error(
          "VITE_VAPID_PUBLIC_KEY is missing. Add your VAPID public key to Vercel Environment Variables."
        );
      }

      const permission = await Notification.requestPermission();

      if (permission !== "granted") {
        throw new Error(
          "Notification permission was not granted. Please allow notifications in your browser settings."
        );
      }

      const registration = await navigator.serviceWorker.ready;

      let pushSubscription =
        await registration.pushManager.getSubscription();

      if (!pushSubscription) {
        pushSubscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            vapidPublicKey
          ) as BufferSource,
        });
      }

      const subscriptionJson = pushSubscription.toJSON();
      const endpoint = subscriptionJson.endpoint;
      const p256dh = subscriptionJson.keys?.p256dh;
      const auth = subscriptionJson.keys?.auth;

      if (!endpoint || !p256dh || !auth) {
        throw new Error(
          "The browser returned an incomplete push subscription. Please try again."
        );
      }

      const { data: existingSubscription, error: lookupError } =
        await supabase
          .from("push_subscriptions")
          .select("id, user_id")
          .eq("endpoint", endpoint)
          .maybeSingle();

      if (lookupError) throw lookupError;

      if (existingSubscription) {
        if (existingSubscription.user_id !== currentUser.id) {
          throw new Error(
            "This browser subscription is already registered to another account. Please use a separate browser profile or device."
          );
        }
      } else {
        const { error: saveError } = await supabase
          .from("push_subscriptions")
          .insert({
            user_id: currentUser.id,
            endpoint,
            p256dh,
            auth,
          });

        if (saveError) throw saveError;
      }

      setNotificationsEnabled(true);
      setNotificationStatus("Notifications enabled on this device.");
    } catch (err) {
      console.error("Enable notifications error:", err);

      setNotificationsEnabled(false);

      setNotificationStatus(
        err instanceof Error
          ? err.message
          : "Unable to enable notifications."
      );
    } finally {
      setNotificationLoading(false);
    }
  };

  // -------------------- LOGOUT --------------------

  const handleLogout = async () => {
    setMenuOpen(false);

    const { error: signOutError } = await supabase.auth.signOut();

    if (signOutError) {
      setError(signOutError.message);
    }
  };

  // -------------------- ADD TODO --------------------

  const addTodo = useCallback(
    async (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      if (!currentUser) return;

      const trimmedInput = input.trim();

      if (!trimmedInput) return;

      if (!selectedListId) {
        setError("Create or select a shopping list first.");
        return;
      }

      const { error: insertError } = await supabase
        .from("todos")
        .insert({
          label: trimmedInput,
          checked: false,
          list_id: selectedListId,
          created_by: currentUser.id,
        });

      if (insertError) {
        console.error("Add task error:", insertError);
        setError(insertError.message);
        return;
      }

      setInput("");
      await loadTodos();
    },
    [input, currentUser, selectedListId, loadTodos]
  );

  // -------------------- CLAIM TODO --------------------

  const claimTodo = useCallback(
    async (id: string) => {
      if (!currentUser) return;

      const { data, error: claimError } = await supabase
        .from("todos")
        .update({
          claimed_by: currentUser.id,
          claimed_by_name: currentUserName,
          claimed_at: new Date().toISOString(),
        })
        .eq("id", id)
        .is("claimed_by", null)
        .select("id")
        .maybeSingle();

      if (claimError) {
        console.error("Claim error:", claimError);
        setError(claimError.message);
        return;
      }

      if (!data) {
        setError("This task has already been claimed.");
      }

      await loadTodos();
    },
    [currentUser, currentUserName, loadTodos]
  );

  // -------------------- RELEASE TODO --------------------

  const releaseTodo = useCallback(
    async (id: string) => {
      if (!currentUser) return;

      const { error: releaseError } = await supabase
        .from("todos")
        .update({
          claimed_by: null,
          claimed_by_name: null,
          claimed_at: null,
        })
        .eq("id", id)
        .eq("claimed_by", currentUser.id);

      if (releaseError) {
        console.error("Release error:", releaseError);
        setError(releaseError.message);
        return;
      }

      await loadTodos();
    },
    [currentUser, loadTodos]
  );

  // -------------------- CHECK / UNCHECK TODO --------------------

  const handleChange = useCallback(
    async (id: string) => {
      if (!currentUser) return;

      const todo = todos.find((item) => item.id === id);

      if (!todo || todo.claimedBy !== currentUser.id) return;

      const newCheckedStatus = !todo.checked;

      const { error: updateError } = await supabase
        .from("todos")
        .update({
          checked: newCheckedStatus,
          completed_at: newCheckedStatus
            ? new Date().toISOString()
            : null,
        })
        .eq("id", id)
        .eq("claimed_by", currentUser.id);

      if (updateError) {
        console.error("Update error:", updateError);
        setError(updateError.message);
        return;
      }

      await loadTodos();
    },
    [currentUser, todos, loadTodos]
  );

  // -------------------- DELETE TODO --------------------

  const deleteTodo = useCallback(
    async (id: string) => {
      if (!currentUser) return;

      const todo = todos.find((item) => item.id === id);

      if (!todo) return;

      if (
        todo.claimedBy !== null &&
        todo.claimedBy !== currentUser.id
      ) {
        return;
      }

      const { error: deleteError } = await supabase
        .from("todos")
        .delete()
        .eq("id", id);

      if (deleteError) {
        console.error("Delete error:", deleteError);
        setError(deleteError.message);
        return;
      }

      await loadTodos();
    },
    [currentUser, todos, loadTodos]
  );

  // -------------------- CLEAR COMPLETED --------------------

  const clearCompleted = useCallback(async () => {
    if (!currentUser) return;

    const deletableIds = todos
      .filter(
        (todo) =>
          todo.list_id === selectedListId &&
          todo.checked &&
          (
            todo.claimedBy === null ||
            todo.claimedBy === currentUser.id
          )
      )
      .map((todo) => todo.id);

    if (deletableIds.length === 0) return;

    const { error: clearError } = await supabase
      .from("todos")
      .delete()
      .in("id", deletableIds);

    if (clearError) {
      console.error("Clear error:", clearError);
      setError(clearError.message);
      return;
    }

    await loadTodos();
  }, [currentUser, todos, selectedListId, loadTodos]);

  // -------------------- FILTER TODOS --------------------

  const selectedListTodos = useMemo(
    () => todos.filter((todo) => todo.list_id === selectedListId),
    [todos, selectedListId]
  );

  const visibleTodos = useMemo(() => {
    let filteredTodos = selectedListTodos;

    if (filter === "active") {
      filteredTodos = selectedListTodos.filter((todo) => !todo.checked);
    }

    if (filter === "completed") {
      filteredTodos = selectedListTodos.filter((todo) => todo.checked);
    }

    return sortTodos(filteredTodos);
  }, [selectedListTodos, filter]);

  const activeCount = selectedListTodos.filter(
    (todo) => !todo.checked
  ).length;

  const completedCount = selectedListTodos.filter(
    (todo) => todo.checked
  ).length;

  // -------------------- SWITCH PERSONAL / HOUSEHOLD --------------------

  const changeLocation = (householdId: string) => {
    setSelectedHouseholdId(householdId);
    setSelectedListId("");
    setFilter("all");
    setInput("");
    setListManagerOpen(false);
    setIsRenamingList(false);
    setError("");
    setMenuOpen(false);
    setHouseholdManagerOpen(false);
  };

  // -------------------- SHOPPING LIST ACTIONS --------------------

  const createShoppingList = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const name = newListName.trim();

    if (!name || !currentUser) return;

    const { data, error: createError } = await supabase
      .from("shopping_lists")
      .insert({
        name,
        created_by: currentUser.id,
        household_id: selectedHouseholdId || null,
      })
      .select("id, name, household_id, created_by")
      .single();

    if (createError) {
      setError(
        createError.code === "23505"
          ? "A list with that name already exists."
          : createError.message
      );
      return;
    }

    setShoppingLists((current) =>
      [...current, data].sort((a, b) => a.name.localeCompare(b.name))
    );

    setSelectedListId(data.id);
    setNewListName("");
    setFilter("all");
    setError("");
    setListManagerOpen(false);
  };

  const startRenamingList = () => {
    const selectedList = shoppingLists.find(
      (list) => list.id === selectedListId
    );

    if (!selectedList) return;

    setRenameListName(selectedList.name);
    setIsRenamingList(true);
    setError("");
  };

  const cancelRenamingList = () => {
    setIsRenamingList(false);
    setRenameListName("");
  };

  const renameShoppingList = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();

    const selectedList = shoppingLists.find(
      (list) => list.id === selectedListId
    );

    if (!selectedList) return;

    const name = renameListName.trim();

    if (!name) {
      setError("List name cannot be empty.");
      return;
    }

    const { data, error: renameError } = await supabase
      .from("shopping_lists")
      .update({ name })
      .eq("id", selectedList.id)
      .select("id, name, household_id, created_by")
      .single();

    if (renameError) {
      setError(
        renameError.code === "23505"
          ? "A list with that name already exists."
          : renameError.message
      );
      return;
    }

    setShoppingLists((current) =>
      current
        .map((list) => list.id === data.id ? data : list)
        .sort((a, b) => a.name.localeCompare(b.name))
    );

    setIsRenamingList(false);
    setRenameListName("");
    setError("");
  };

  const deleteShoppingList = async () => {
    const selectedList = shoppingLists.find(
      (list) => list.id === selectedListId
    );

    if (!selectedList) return;

    if (selectedList.name === "General" && !selectedHouseholdId) {
      setError("The General list cannot be deleted.");
      return;
    }

    if (todos.some((todo) => todo.list_id === selectedList.id)) {
      setError(
        "This list still contains items. Delete its items before deleting the list."
      );
      return;
    }

    if (!window.confirm(`Delete the empty list '${selectedList.name}'?`)) {
      return;
    }

    const { error: deleteListError } = await supabase
      .from("shopping_lists")
      .delete()
      .eq("id", selectedList.id);

    if (deleteListError) {
      setError(deleteListError.message);
      return;
    }

    const remaining = shoppingLists.filter(
      (list) => list.id !== selectedList.id
    );

    setShoppingLists(remaining);

    setSelectedListId(
      remaining.find((list) => list.name === "General")?.id ||
      remaining[0]?.id ||
      ""
    );

    setIsRenamingList(false);
    setRenameListName("");
    setError("");
  };

  // -------------------- UI --------------------

  if (authLoading) {
    return <LoadingText>Checking authentication...</LoadingText>;
  }

  if (!currentUser) {
    return <Auth onAuthenticated={() => {}} />;
  }

  if (loading) {
    return <LoadingText>Loading shared tasks...</LoadingText>;
  }

  return (
    <>
      {menuOpen && (
        <MenuBackdrop onClick={() => setMenuOpen(false)} />
      )}

      <SideMenu $open={menuOpen}>
        <SideMenuHeader>
          <SideMenuTitle>Account</SideMenuTitle>

          <CloseMenuButton
            type="button"
            onClick={() => setMenuOpen(false)}
            aria-label="Close menu"
          >
            ×
          </CloseMenuButton>
        </SideMenuHeader>

        <UserProfile>
          <UserAvatar>
            {(currentUserName || "U").charAt(0).toUpperCase()}
          </UserAvatar>

          <UserDetails>
            <UserName>
              {currentUserName || "Loading profile..."}
            </UserName>
            <UserLabel>Logged in</UserLabel>
          </UserDetails>
        </UserProfile>

        <MenuDivider />

        {/* HOUSEHOLD MANAGEMENT - SIDE MENU ONLY */}

        <MenuSectionHeading>
          <span>Households</span>

          <ToggleListManagerButton
            type="button"
            onClick={() => {
              setHouseholdManagerOpen((open) => !open);
              setError("");
            }}
            aria-expanded={householdManagerOpen}
            aria-label={
              householdManagerOpen
                ? "Close household management"
                : "Open household management"
            }
          >
            {householdManagerOpen ? "−" : "+"}
          </ToggleListManagerButton>
        </MenuSectionHeading>

        <HouseholdSelector
          value={selectedHouseholdId}
          onChange={(event) => changeLocation(event.target.value)}
        >
          <option value="">DonMan</option>

          {households.map((household) => (
            <option key={household.id} value={household.id}>
              {household.name}
              {household.owner_id === currentUser.id ? " (Owner)" : ""}
            </option>
          ))}
        </HouseholdSelector>

        {selectedHousehold && (
          <HouseholdDescription>
            Viewing <strong>{selectedHousehold.name}</strong>.
          </HouseholdDescription>
        )}

        {householdManagerOpen && (
          <HouseholdManagement>
            {ownsHousehold ? (
              <>
                <ManagementTitle>Household Ownership</ManagementTitle>

                <p>
                  You already own a household. You can continue to join
                  other households through invitations, but you cannot
                  create another household.
                </p>
              </>
            ) : (
              <>
                <ManagementTitle>Create a Household</ManagementTitle>

                <p>
                  Create your own household to organize shopping lists
                  with invited household members. You can still belong
                  to other households as a member.
                </p>

                <NewListForm onSubmit={createHousehold}>
                  <Input
                    type="text"
                    placeholder="Household name"
                    value={newHouseholdName}
                    maxLength={100}
                    onChange={(event) =>
                      setNewHouseholdName(event.target.value)
                    }
                  />

                  <Button
                    type="submit"
                    disabled={
                      !newHouseholdName.trim() || householdCreating
                    }
                  >
                    {householdCreating ? "Creating..." : "Create"}
                  </Button>
                </NewListForm>
              </>
            )}

            <HouseholdList>
              {households.length === 0 ? (
                <HouseholdEmpty>
                  You haven't created or joined a household yet.
                </HouseholdEmpty>
              ) : (
                households.map((household) => (
                  <HouseholdItem key={household.id}>
                    <span>{household.name}</span>

                    <HouseholdRole>
                      {household.owner_id === currentUser.id
                        ? "Owner"
                        : "Member"}
                    </HouseholdRole>
                  </HouseholdItem>
                ))
              )}
            </HouseholdList>
          </HouseholdManagement>
        )}

        <MenuDivider />

        <MenuLogoutButton
          type="button"
          onClick={handleLogout}
        >
          <span>↪</span>
          Logout
        </MenuLogoutButton>
      </SideMenu>

      {/* MAIN SHOPPING PAGE */}

      <Wrapper>
        <TopBar>
          <Title>పొట్ట తిప్పలు</Title>

          <MenuToggleButton
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open side menu"
          >
            ☰
          </MenuToggleButton>
        </TopBar>

        {error && <ErrorMessage>{error}</ErrorMessage>}

        <NotificationArea>
          {!notificationsEnabled && (
            <NotificationButton
              type="button"
              onClick={enableNotifications}
              disabled={notificationLoading}
            >
              {notificationLoading
                ? "Enabling..."
                : "Enable Notifications"}
            </NotificationButton>
          )}

          {notificationStatus && (
            <NotificationStatus>
              {notificationStatus}
            </NotificationStatus>
          )}
        </NotificationArea>

        {/* SHOPPING LISTS */}

        <ShoppingListsHeading>
          <SectionHeading>
            {selectedHousehold
              ? `${selectedHousehold.name} Shopping Lists`
              : "Shopping Lists"}
          </SectionHeading>

          <ToggleListManagerButton
            type="button"
            onClick={() => {
              setListManagerOpen((open) => !open);
              setIsRenamingList(false);
              setError("");
            }}
            aria-expanded={listManagerOpen}
            aria-label={
              listManagerOpen
                ? "Close shopping list management"
                : "Open shopping list management"
            }
          >
            {listManagerOpen ? "−" : "+"}
          </ToggleListManagerButton>
        </ShoppingListsHeading>

        <ListTabs>
          {shoppingLists.map((list) => (
            <ListTab
              key={list.id}
              type="button"
              $active={selectedListId === list.id}
              onClick={() => {
                setSelectedListId(list.id);
                setFilter("all");
                setError("");
                setIsRenamingList(false);
              }}
            >
              {list.name} (
                {todos.filter((todo) => todo.list_id === list.id).length}
              )
            </ListTab>
          ))}
        </ListTabs>

        {shoppingLists.length === 0 && (
          <EmptyListsMessage>
            {selectedHousehold
              ? "This household doesn't have any shopping lists yet. Create one below."
              : "You don't have any personal shopping lists."}
          </EmptyListsMessage>
        )}

        {listManagerOpen && (
          <ListManagement>
            <NewListForm onSubmit={createShoppingList}>
              <Input
                type="text"
                placeholder="New store/list name"
                value={newListName}
                onChange={(event) => setNewListName(event.target.value)}
              />

              <Button type="submit" disabled={!newListName.trim()}>
                Add List
              </Button>
            </NewListForm>

            <ListManagementActions>
              <SmallActionButton
                type="button"
                onClick={startRenamingList}
                disabled={!selectedListId}
              >
                Rename
              </SmallActionButton>

              <SmallActionButton
                type="button"
                onClick={deleteShoppingList}
                disabled={
                  !selectedListId ||
                  (
                    !selectedHouseholdId &&
                    shoppingLists.find(
                      (list) => list.id === selectedListId
                    )?.name === "General"
                  )
                }
              >
                Delete List
              </SmallActionButton>
            </ListManagementActions>

            {isRenamingList && (
              <RenameListForm onSubmit={renameShoppingList}>
                <Input
                  type="text"
                  placeholder="Enter new list name"
                  value={renameListName}
                  onChange={(event) =>
                    setRenameListName(event.target.value)
                  }
                  autoFocus
                />

                <Button type="submit" disabled={!renameListName.trim()}>
                  Save
                </Button>

                <SmallActionButton
                  type="button"
                  onClick={cancelRenamingList}
                >
                  Cancel
                </SmallActionButton>
              </RenameListForm>
            )}
          </ListManagement>
        )}

        <SectionHeading>
          {shoppingLists.find(
            (list) => list.id === selectedListId
          )?.name || "Selected list"} Items
        </SectionHeading>

        <Form onSubmit={addTodo}>
          <Input
            type="text"
            placeholder="Enter a new item..."
            value={input}
            onChange={(event) => setInput(event.target.value)}
          />

          <Button type="submit">Add Item</Button>
        </Form>

        <FilterContainer>
          <FilterButton
            active={filter === "all"}
            onClick={() => setFilter("all")}
          >
            All ({selectedListTodos.length})
          </FilterButton>

          <FilterButton
            active={filter === "active"}
            onClick={() => setFilter("active")}
          >
            Active ({activeCount})
          </FilterButton>

          <FilterButton
            active={filter === "completed"}
            onClick={() => setFilter("completed")}
          >
            Completed ({completedCount})
          </FilterButton>
        </FilterContainer>

        <List>
          {visibleTodos.map((todo) => {
            const isClaimedByCurrentUser =
              todo.claimedBy === currentUser.id;

            const isClaimedByOtherUser =
              todo.claimedBy !== null &&
              todo.claimedBy !== currentUser.id;

            return (
              <ListItem
                key={todo.id}
                $checked={todo.checked}
                $claimed={todo.claimedBy !== null}
              >
                <TaskContent>
                  <Checkbox
                    type="checkbox"
                    checked={todo.checked}
                    disabled={!isClaimedByCurrentUser}
                    onChange={() => handleChange(todo.id)}
                  />

                  <TaskLabel $checked={todo.checked}>
                    {todo.label}
                  </TaskLabel>
                </TaskContent>

                <TaskActions>
                  {todo.claimedBy === null && (
                    <ClaimButton onClick={() => claimTodo(todo.id)}>
                      Claim
                    </ClaimButton>
                  )}

                  {isClaimedByCurrentUser && (
                    <ReleaseButton onClick={() => releaseTodo(todo.id)}>
                      Release
                    </ReleaseButton>
                  )}

                  {isClaimedByOtherUser && (
                    <ClaimStatus>
                      Claimed by {todo.claimedByName || "Another user"}
                    </ClaimStatus>
                  )}

                  {!isClaimedByOtherUser && (
                    <DeleteButton onClick={() => deleteTodo(todo.id)}>
                      Delete
                    </DeleteButton>
                  )}
                </TaskActions>
              </ListItem>
            );
          })}
        </List>

        <Footer>
          <span>
            {activeCount} active / {completedCount} completed
          </span>

          <ClearButton onClick={clearCompleted}>
            Clear Completed
          </ClearButton>
        </Footer>
      </Wrapper>
    </>
  );
};

// -------------------- STYLED COMPONENTS --------------------

const Wrapper = styled.div`
  max-width: 650px;
  margin: 50px auto;
  padding: 25px;
  font-family: Arial, sans-serif;
  background: rgba(255, 255, 255, 0.25);
  backdrop-filter: blur(3px);
  border-radius: 10px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
`;

const TopBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  margin-bottom: 25px;
`;

const Title = styled.h1`
  text-align: center;
  margin: 0;
`;

const MenuToggleButton = styled.button`
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  font-size: 25px;
  background: rgba(255, 255, 255, 0.7);
  border: 1px solid #aaa;
  border-radius: 7px;
  cursor: pointer;
  color: #333;

  &:hover {
    background: rgba(255, 255, 255, 0.95);
  }
`;

const MenuBackdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.35);
`;

const SideMenu = styled.aside<{ $open: boolean }>`
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 1001;
  width: 320px;
  max-width: 90vw;
  padding: 22px;
  box-sizing: border-box;
  overflow-y: auto;
  background: #ffffff;
  box-shadow: -4px 0 18px rgba(0, 0, 0, 0.2);
  transform: translateX(${({ $open }) => $open ? "0" : "110%"});
  transition: transform 0.25s ease;
  visibility: ${({ $open }) => $open ? "visible" : "hidden"};
`;

const SideMenuHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 25px;
`;

const SideMenuTitle = styled.h2`
  margin: 0;
  font-size: 21px;
  color: #333;
`;

const CloseMenuButton = styled.button`
  width: 34px;
  height: 34px;
  border: none;
  background: #eeeeee;
  color: #333;
  border-radius: 50%;
  font-size: 25px;
  cursor: pointer;
`;

const UserProfile = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
`;

const UserAvatar = styled.div`
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  border-radius: 50%;
  background: #007bff;
  color: white;
  font-size: 21px;
  font-weight: bold;
`;

const UserDetails = styled.div`
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
`;

const UserName = styled.div`
  font-size: 15px;
  font-weight: bold;
  color: #333;
  overflow-wrap: anywhere;
`;

const UserLabel = styled.div`
  font-size: 12px;
  color: #777;
`;

const MenuDivider = styled.div`
  height: 1px;
  background: #e5e5e5;
  margin: 18px 0;
`;

const MenuSectionHeading = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 8px 0 12px;
  font-size: 17px;
  font-weight: bold;
  color: #333;
`;

const MenuLogoutButton = styled.button`
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border: none;
  border-radius: 7px;
  background: #fff0f0;
  color: #dc3545;
  font-size: 15px;
  font-weight: bold;
  text-align: left;
  cursor: pointer;

  &:hover {
    background: #ffe0e0;
  }
`;

const NotificationArea = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  margin-bottom: 12px;
`;

const NotificationButton = styled.button`
  padding: 8px 12px;
  background: #1565c0;
  color: white;
  border: none;
  border-radius: 5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const NotificationStatus = styled.p`
  margin: 8px 0 16px;
  color: #444;
  text-align: center;
  font-size: 13px;
`;

const Form = styled.form`
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
`;

const Input = styled.input`
  flex: 1;
  min-width: 0;
  padding: 12px;
  border: 1px solid #ccc;
  border-radius: 5px;
  font-size: 15px;
`;

const Button = styled.button`
  padding: 10px 18px;
  background: #333;
  color: white;
  border: none;
  border-radius: 5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const FilterContainer = styled.div`
  display: flex;
  justify-content: center;
  gap: 10px;
  margin-bottom: 20px;
`;

const FilterButton = styled.button<{ active: boolean }>`
  padding: 8px 14px;
  border: none;
  border-radius: 5px;
  cursor: pointer;
  background: ${({ active }) => active ? "#333" : "#eeeeee"};
  color: ${({ active }) => active ? "#ffffff" : "#333333"};
`;

const SectionHeading = styled.h3`
  margin: 18px 0 10px;
  color: #333;
`;

const ShoppingListsHeading = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 18px 0 10px;

  h3 {
    margin: 0;
  }
`;

const HouseholdSelector = styled.select`
  width: 100%;
  padding: 11px;
  border: 1px solid #aaa;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.8);
  color: #333;
  font-size: 15px;
`;

const HouseholdDescription = styled.p`
  margin: 8px 0;
  font-size: 13px;
  color: #444;
`;

const HouseholdManagement = styled.div`
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin: 12px 0 18px;
  padding: 14px;
  background: rgba(245, 245, 245, 0.9);
  border: 1px solid rgba(150, 150, 150, 0.35);
  border-radius: 8px;

  p {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: #555;
  }
`;

const ManagementTitle = styled.h4`
  margin: 0;
  color: #333;
`;

const HouseholdList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 7px;
  margin-top: 8px;
`;

const HouseholdItem = styled.div`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 9px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.7);
  overflow-wrap: anywhere;
`;

const HouseholdRole = styled.span`
  flex-shrink: 0;
  font-size: 12px;
  color: #555;
`;

const HouseholdEmpty = styled.p`
  font-size: 13px;
  color: #666;
`;

const EmptyListsMessage = styled.p`
  margin: 12px 0;
  padding: 12px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.45);
  color: #555;
  font-size: 13px;
`;

const ToggleListManagerButton = styled.button`
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  font-weight: bold;
  line-height: 1;
  background: rgba(255, 255, 255, 0.65);
  color: #333;
  border: 1px solid #aaa;
  border-radius: 6px;
  cursor: pointer;

  &:hover {
    background: rgba(255, 255, 255, 0.9);
  }
`;

const ListTabs = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
`;

const ListTab = styled.button<{ $active: boolean }>`
  padding: 8px 13px;
  border: 1px solid ${({ $active }) => $active ? "#007bff" : "#ccc"};
  border-radius: 18px;
  background: ${({ $active }) => $active ? "#007bff" : "#f5f5f5"};
  color: ${({ $active }) => $active ? "#fff" : "#333"};
  cursor: pointer;
`;

const ListManagement = styled.div`
  display: flex;
  flex-direction: column;
  gap: 9px;
  margin-bottom: 18px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.35);
  border: 1px solid rgba(150, 150, 150, 0.35);
  border-radius: 8px;
`;

const NewListForm = styled.form`
  display: flex;
  gap: 8px;
`;

const RenameListForm = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(120, 120, 120, 0.3);
`;

const ListManagementActions = styled.div`
  display: flex;
  gap: 8px;
`;

const SmallActionButton = styled.button`
  padding: 6px 10px;
  background: #eeeeee;
  color: #333;
  border: 1px solid #ccc;
  border-radius: 5px;
  cursor: pointer;

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

const List = styled.ul`
  list-style: none;
  padding: 0;
  margin: 0;
`;

const ListItem = styled.li<{
  $checked: boolean;
  $claimed: boolean;
}>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px;
  margin-bottom: 10px;
  border-radius: 6px;

  background-color: ${({ $checked, $claimed }) =>
    $checked || $claimed
      ? "rgba(255, 0, 0, 0.25)"
      : "rgba(0, 128, 0, 0.25)"};

  border: 1px solid
    ${({ $checked, $claimed }) =>
      $checked || $claimed ? "#ff0000" : "#008000"};

  color: #222;
`;

const TaskContent = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
`;

const Checkbox = styled.input`
  width: 18px;
  height: 18px;
  cursor: pointer;
`;

const TaskLabel = styled.span<{ $checked: boolean }>`
  text-decoration: ${({ $checked }) =>
    $checked ? "line-through" : "none"};
  overflow-wrap: anywhere;
`;

const TaskActions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

const ClaimButton = styled.button`
  padding: 6px 12px;
  background: #007bff;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
`;

const ReleaseButton = styled.button`
  padding: 6px 12px;
  background: #ff9800;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
`;

const DeleteButton = styled.button`
  padding: 6px 12px;
  background: #dc3545;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
`;

const ClaimStatus = styled.span`
  font-size: 12px;
  font-weight: bold;
  color: #b00000;
`;

const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 20px;
`;

const ClearButton = styled.button`
  padding: 8px 12px;
  background: #dc3545;
  color: white;
  border: none;
  border-radius: 5px;
  cursor: pointer;
`;

const LoadingText = styled.p`
  text-align: center;
  margin-top: 80px;
  font-family: Arial, sans-serif;
`;

const ErrorMessage = styled.p`
  color: #b00000;
  text-align: center;
  font-size: 13px;
`;

export default App;
