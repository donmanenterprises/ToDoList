import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { v4 as uuid } from "uuid";
import styled from "@emotion/styled";

// -------------------- TYPES --------------------

type Todo = {
  id: string;
  label: string;
  checked: boolean;
  created_at: number;
  completed_at: number | null;
  claimedBy: string | null;
  claimedAt: number | null;
};

type Filter = "all" | "active" | "completed";

type User = {
  id: string;
  name: string;
};

// -------------------- USERS --------------------

const users: User[] = [
  { id: "1", name: "Sathish" },
  { id: "2", name: "Sruthi" },
  { id: "3", name: "Anu" },
  { id: "4", name: "Tarun" },
];

const STORAGE_KEY = "todos";

// -------------------- LOCAL STORAGE --------------------

const loadTodos = (): Todo[] => {
  try {
    const savedTodos = localStorage.getItem(STORAGE_KEY);

    if (!savedTodos) return [];

    const parsedTodos = JSON.parse(savedTodos);

    if (!Array.isArray(parsedTodos)) return [];

    return parsedTodos.map((todo: any) => ({
      ...todo,
      claimedBy: todo.claimedBy ?? null,
      claimedAt: todo.claimedAt ?? null,
      completed_at: todo.completed_at ?? null,
    }));
  } catch {
    return [];
  }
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
  const [todos, setTodos] = useState<Todo[]>(loadTodos);

  const [input, setInput] = useState("");

  const [filter, setFilter] = useState<Filter>("all");

  const [currentUser, setCurrentUser] = useState("1");

  // -------------------- SAVE TODOS --------------------

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
  }, [todos]);

  // -------------------- SYNC BROWSER TABS --------------------

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue) {
        try {
          setTodos(JSON.parse(event.newValue));
        } catch {
          console.error("Unable to synchronize todos");
        }
      }
    };

    window.addEventListener("storage", handleStorage);

    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  // -------------------- ADD TODO --------------------

  const addTodo = useCallback(
    (event: React.FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      const trimmedInput = input.trim();

      if (!trimmedInput) return;

      const newTodo: Todo = {
        id: uuid(),
        label: trimmedInput,
        checked: false,
        created_at: Date.now(),
        completed_at: null,
        claimedBy: null,
        claimedAt: null,
      };

      setTodos((previousTodos) => [
        ...previousTodos,
        newTodo,
      ]);

      setInput("");
    },
    [input]
  );

  // -------------------- CLAIM TODO --------------------

  const claimTodo = useCallback((id: string) => {
    setTodos((previousTodos) =>
      previousTodos.map((todo) => {
        if (todo.id !== id) return todo;

        if (todo.claimedBy !== null) return todo;

        return {
          ...todo,
          claimedBy: currentUser,
          claimedAt: Date.now(),
        };
      })
    );
  }, [currentUser]);

  // -------------------- RELEASE TODO --------------------

  const releaseTodo = useCallback((id: string) => {
    setTodos((previousTodos) =>
      previousTodos.map((todo) => {
        if (
          todo.id !== id ||
          todo.claimedBy !== currentUser
        ) {
          return todo;
        }

        return {
          ...todo,
          claimedBy: null,
          claimedAt: null,
        };
      })
    );
  }, [currentUser]);

  // -------------------- CHECK / UNCHECK TODO --------------------

  const handleChange = useCallback(
    (id: string) => {
      setTodos((previousTodos) =>
        previousTodos.map((todo) => {
          if (todo.id !== id) return todo;

          // Only the user who claimed the task can complete it.
          if (todo.claimedBy !== currentUser) {
            return todo;
          }

          const newCheckedStatus = !todo.checked;

          return {
            ...todo,
            checked: newCheckedStatus,
            completed_at: newCheckedStatus
              ? Date.now()
              : null,
          };
        })
      );
    },
    [currentUser]
  );

  // -------------------- DELETE TODO --------------------

  const deleteTodo = useCallback(
    (id: string) => {
      setTodos((previousTodos) =>
        previousTodos.filter((todo) => {
          if (todo.id !== id) return true;

          // Do not delete another user's claimed task.
          return (
            todo.claimedBy !== null &&
            todo.claimedBy !== currentUser
          );
        })
      );
    },
    [currentUser]
  );

  // -------------------- CLEAR COMPLETED --------------------

  const clearCompleted = useCallback(() => {
    setTodos((previousTodos) =>
      previousTodos.filter((todo) => {
        if (!todo.checked) return true;

        // Preserve completed tasks claimed by another user.
        return (
          todo.claimedBy !== null &&
          todo.claimedBy !== currentUser
        );
      })
    );
  }, [currentUser]);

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

  const currentUserName =
    users.find((user) => user.id === currentUser)?.name;

  // -------------------- UI --------------------

  return (
    <Wrapper>
      <Title>My Todo List</Title>

      <UserSection>
        <label htmlFor="currentUser">
          Current User:
        </label>

        <UserSelect
          id="currentUser"
          value={currentUser}
          onChange={(event) =>
            setCurrentUser(event.target.value)
          }
        >
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.name}
            </option>
          ))}
        </UserSelect>
      </UserSection>

      <Form onSubmit={addTodo}>
        <Input
          type="text"
          placeholder="Enter a new task..."
          value={input}
          onChange={(event) =>
            setInput(event.target.value)
          }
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
            todo.claimedBy === currentUser;

          const isClaimedByOtherUser =
            todo.claimedBy !== null &&
            todo.claimedBy !== currentUser;

          const claimedUser = users.find(
            (user) => user.id === todo.claimedBy
          );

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
                    Claimed by {claimedUser?.name ?? "Another user"}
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

      <CurrentUserText>
        Logged in as: {currentUserName}
      </CurrentUserText>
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
  gap: 10px;
  margin-bottom: 20px;
`;

const UserSelect = styled.select`
  padding: 8px;
  border-radius: 5px;
  border: 1px solid #ccc;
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

export default App;