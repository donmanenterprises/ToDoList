import React, { useState } from "react";
import styled from "@emotion/styled";
import { supabase } from "./supabase";

type AuthProps = {
  onAuthenticated: () => void;
};

export default function Auth({ onAuthenticated }: AuthProps) {
  const [isRegistering, setIsRegistering] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);

    try {
      if (isRegistering) {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              display_name: displayName.trim(),
            },
          },
        });

        if (error) throw error;

        if (data.session) {
          onAuthenticated();
        } else {
          setMessage("Registration successful. Check your email to confirm your account, then log in.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });

        if (error) throw error;

        onAuthenticated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Container>
      <Form onSubmit={handleSubmit}>
        <h2>{isRegistering ? "Create Account" : "Welcome Back"}</h2>

        {isRegistering && (
          <Input
            type="text"
            placeholder="Display name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            required
          />
        )}

        <Input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />

        <Input
          type="password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          minLength={6}
          required
        />

        {error && <ErrorText>{error}</ErrorText>}
        {message && <SuccessText>{message}</SuccessText>}

        <Button type="submit" disabled={loading}>
          {loading
            ? "Please wait..."
            : isRegistering
            ? "Register"
            : "Login"}
        </Button>

        <Toggle
          type="button"
          onClick={() => {
            setIsRegistering(!isRegistering);
            setError("");
            setMessage("");
          }}
        >
          {isRegistering
            ? "Already have an account? Login"
            : "New user? Create an account"}
        </Toggle>
      </Form>
    </Container>
  );
}

const Container = styled.div`
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
`;

const Form = styled.form`
  width: 320px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 30px;
  border-radius: 12px;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.12);
`;

const Input = styled.input`
  padding: 12px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font-size: 15px;
`;

const Button = styled.button`
  padding: 12px;
  border: none;
  border-radius: 6px;
  background: #2563eb;
  color: white;
  font-size: 16px;
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
`;

const Toggle = styled.button`
  border: none;
  background: transparent;
  color: #2563eb;
  cursor: pointer;
`;

const ErrorText = styled.p`
  color: #dc2626;
  font-size: 13px;
`;

const SuccessText = styled.p`
  color: #15803d;
  font-size: 13px;
`;