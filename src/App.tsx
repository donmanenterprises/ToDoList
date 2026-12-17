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
};

type Filter = "all" | "active" | "completed";

type SupabaseUser = {
  id: string;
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

  const [input, setInput] = useState("");

  const [filter, setFilter] = useState<Filter>("all");

  const [currentUser, setCurrentUser] =
    useState<SupabaseUser | null>(null);

  const [currentUserName, setCurrentUserName] = useState("");
  const [authLoading, setAuthLoading] = useState(true);
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState("");

  // -------------------- AUTHENTICATION --------------------

  useEffect(() => {
    let mounted = true;

    const initializeAuth = async () => {
      try {
        const {
          data: { session },
          error: sessionError,
        } = await supabase.auth.getSession();

        if (sessionError) {
          throw sessionError;
        }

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

  // -------------------- LOAD TODOS --------------------

  const loadTodos = useCallback(async () => {
    const {
      data,
      error: fetchError,
    } = await supabase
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
    }));

    setTodos(mappedTodos);
    setError("");
  }, []);

  // -------------------- INITIAL DATA LOAD --------------------

  useEffect(() => {
    if (!currentUser) return;

    const initializeTodos = async () => {
      setLoading(true);
      await loadTodos();
      setLoading(false);
    };

    initializeTodos();

  }, [currentUser, loadTodos]);

  // -------------------- REALTIME SYNCHRONIZATION --------------------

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
        () => {
          loadTodos();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUser, loadTodos]);

  // -------------------- LOGOUT --------------------

  const handleLogout = async () => {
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

      const { error: insertError } = await supabase
        .from("todos")
        .insert({
          label: trimmedInput,
          checked: false,
        });

      if (insertError) {
        console.error("Add task error:", insertError);
        setError(insertError.message);
        return;
      }

      setInput("");

      await loadTodos();
    },
    [input, currentUser, loadTodos]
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

      if (!todo || todo.claimedBy !== currentUser.id) {
        return;
      }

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
  }, [currentUser, todos, loadTodos]);

  // -------------------- FILTER TODOS --------------------

  const visibleTodos = useMemo(() => {
    let filteredTodos = todos;

    if (filter === "active") {
      filteredTodos = todos.filter((todo) => !todo.checked);
    }

    if (filter === "completed") {
      filteredTodos = todos.filter((todo) => todo.checked);
    }

    return sortTodos(filteredTodos);
  }, [todos, filter]);

  // -------------------- COUNTS --------------------

  const activeCount = todos.filter(
    (todo) => !todo.checked
  ).length;

  const completedCount = todos.filter(
    (todo) => todo.checked
  ).length;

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
    <Wrapper>
      <Title>My Todo List</Title>

      {error && <ErrorMessage>{error}</ErrorMessage>}

      <UserSection>
        <CurrentUserText>
          Logged in as: <strong>{currentUserName || "Loading profile..."}</strong>
        </CurrentUserText>
        <LogoutButton type="button" onClick={handleLogout}>
          Logout
        </LogoutButton>
      </UserSection>

      <Form onSubmit={addTodo}>
        <Input
          type="text"
          placeholder="Enter a new task..."
          value={input}
          onChange={(event) => setInput(event.target.value)}
        />

        <Button type="submit">
          Add Task
        </Button>
      </Form>

      <FilterContainer>
        <FilterButton
          active={filter === "all"}
          onClick={() => setFilter("all")}
        >
          All ({todos.length})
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
                  <ClaimButton
                    onClick={() => claimTodo(todo.id)}
                  >
                    Claim
                  </ClaimButton>
                )}

                {isClaimedByCurrentUser && (
                  <ReleaseButton
                    onClick={() => releaseTodo(todo.id)}
                  >
                    Release
                  </ReleaseButton>
                )}

                {isClaimedByOtherUser && (
                  <ClaimStatus>
                    Claimed by {todo.claimedByName || "Another user"}
                  </ClaimStatus>
                )}

                {!isClaimedByOtherUser && (
                  <DeleteButton
                    onClick={() => deleteTodo(todo.id)}
                  >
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
  );
};

// -------------------- STYLED COMPONENTS --------------------

const Wrapper = styled.div`
  max-width: 650px;
  margin: 50px auto;
  padding: 25px;
  font-family: Arial, sans-serif;
  background: #ffffff;
  border-radius: 10px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.1);
`;

const Title = styled.h1`
  text-align: center;
  margin-bottom: 25px;
`;

const UserSection = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 20px;
`;

const LogoutButton = styled.button`
  padding: 8px 14px;
  background: #dc3545;
  color: white;
  border: none;
  border-radius: 5px;
  cursor: pointer;
`;

const Form = styled.form`
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
`;

const Input = styled.input`
  flex: 1;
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

  background: ${({ active }) =>
    active ? "#333" : "#eeeeee"};

  color: ${({ active }) =>
    active ? "#ffffff" : "#333333"};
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
    $checked || $claimed ? "#ffcccc" : "#ccffcc"};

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

const CurrentUserText = styled.p`
  margin-top: 20px;
  text-align: center;
  color: #666;
  font-size: 13px;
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