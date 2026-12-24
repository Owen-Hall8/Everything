
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const API_URL = "http://127.0.0.1:8000";

function People() {
  const { user, token, isLoggedIn } = useAuth();

  const [query, setQuery] = useState("");
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  const [followingById, setFollowingById] = useState({});
  const [followLoadingById, setFollowLoadingById] = useState({});

  // Search users or load community suggestions.
  useEffect(() => {
    const searchTerm = query.trim();

    if (searchTerm.length === 1) {
      setUsers([]);
      setLoading(false);
      setError("");
      return;
    }

    const controller = new AbortController();

    const timeoutId = setTimeout(async () => {
      setLoading(true);
      setError("");

      try {
        const params = new URLSearchParams({
          q: searchTerm,
          limit: "12",
        });

        const response = await fetch(
          `${API_URL}/users/search?${params.toString()}`,
          { signal: controller.signal }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.detail || "Could not find users.");
        }

        setUsers(data);
      } catch (err) {
        if (err.name !== "AbortError") {
          setError(err.message || "Something went wrong.");
          setUsers([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, searchTerm ? 300 : 0);

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [query, retryCount]);

  // Check which displayed users the current user follows.
  useEffect(() => {
    if (!isLoggedIn || !token || users.length === 0) {
      setFollowingById({});
      return;
    }

    let cancelled = false;

    async function fetchFollowStatuses() {
      const results = await Promise.all(
        users.map(async (person) => {
          try {
            const response = await fetch(
              `${API_URL}/users/${encodeURIComponent(
                person.username
              )}/follow-status`,
              {
                headers: {
                  Authorization: `Bearer ${token}`,
                },
              }
            );

            if (!response.ok) {
              return [person.id, false];
            }

            const data = await response.json();

            return [person.id, Boolean(data.following)];
          } catch {
            return [person.id, false];
          }
        })
      );

      if (!cancelled) {
        setFollowingById(Object.fromEntries(results));
      }
    }

    fetchFollowStatuses();

    return () => {
      cancelled = true;
    };
  }, [users, token, isLoggedIn]);

  // Follow or unfollow a user directly from the results.
  async function toggleFollow(person) {
    if (!token || followLoadingById[person.id]) return;

    const currentlyFollowing = Boolean(followingById[person.id]);

    setFollowLoadingById((previous) => ({
      ...previous,
      [person.id]: true,
    }));

    setActionError("");

    try {
      const response = await fetch(
        `${API_URL}/users/${encodeURIComponent(person.username)}/follow`,
        {
          method: currentlyFollowing ? "DELETE" : "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.detail || "Could not update follow status.");
      }

      setFollowingById((previous) => ({
        ...previous,
        [person.id]: !currentlyFollowing,
      }));

      setUsers((previous) =>
        previous.map((listedUser) =>
          listedUser.id === person.id
            ? {
                ...listedUser,
                follower_count: Math.max(
                  0,
                  Number(listedUser.follower_count) +
                    (currentlyFollowing ? -1 : 1)
                ),
              }
            : listedUser
        )
      );
    } catch (err) {
      setActionError(err.message || "Something went wrong.");
    } finally {
      setFollowLoadingById((previous) => ({
        ...previous,
        [person.id]: false,
      }));
    }
  }

  const isSearching = query.trim().length > 0;

  return (
    <main className="people-page">
      <div className="people-breadcrumb">
        <Link to="/">Home</Link>
        <span>/</span>
        <span>People</span>
      </div>

      <header className="people-header">
        <p className="catalog-eyebrow">The Community</p>
        <h1>Find your people.</h1>
        <p>
          Discover what other members are rating.
          Find people who share your interests and follow their activity.
        </p>
      </header>

      <section className="people-search-section">
        <label htmlFor="people-search">
          Search by username
        </label>

        <div className="people-search-box">
          <input
            id="people-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Try searching for a username..."
          />

          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
            >
              Clear
            </button>
          )}
        </div>

        <p className="people-search-hint">
          Search for at least two characters, or browse the community below.
        </p>
      </section>

      {actionError && (
        <p className="rating-action-error">{actionError}</p>
      )}

      <section className="people-results-section">
        <div className="people-results-heading">
          <div>
            <p className="catalog-eyebrow">
              {isSearching ? "Search" : "Discover"}
            </p>

            <h2>
              {isSearching ? "Search results" : "People to discover"}
            </h2>
          </div>

          {!loading && !error && (
            <span>{users.length} members</span>
          )}
        </div>

        {query.trim().length === 1 ? (
          <div className="catalog-empty">
            Enter at least two characters to search.
          </div>
        ) : loading ? (
          <div className="catalog-empty">
            Finding people...
          </div>
        ) : error ? (
          <div className="catalog-empty">
            <p className="catalog-error">{error}</p>
            <button onClick={() => setRetryCount((current) => current + 1)}>
                Try again
            </button>
          </div>
        ) : users.length === 0 ? (
          <div className="catalog-empty">
            <h3>No members found</h3>
            <p>
              Try another username. New members will appear here
              as they join the community.
            </p>
          </div>
        ) : (
          <div className="people-grid">
            {users.map((person) => {
              const isOwnProfile =
                user?.id === person.id ||
                user?.username?.toLowerCase() ===
                  person.username.toLowerCase();

              const isFollowing = Boolean(followingById[person.id]);
              const isFollowLoading =
                Boolean(followLoadingById[person.id]);

              return (
                <article className="people-card" key={person.id}>
                  <div className="people-card-top">
                    <div className="people-avatar">
                      {person.username.charAt(0).toUpperCase()}
                    </div>

                    <div className="people-card-identity">
                      <Link
                        to={`/users/${encodeURIComponent(person.username)}`}
                        className="people-username"
                      >
                        {person.username}
                      </Link>

                      {isOwnProfile && (
                        <span className="people-you-label">You</span>
                      )}
                    </div>
                  </div>

                  <div className="people-card-stats">
                    <div>
                      <strong>{person.total_ratings}</strong>
                      <span>
                        {person.total_ratings === 1
                          ? "Rating"
                          : "Ratings"}
                      </span>
                    </div>

                    <div>
                      <strong>
                        {person.average_score !== null
                          ? Number(person.average_score).toFixed(1)
                          : "—"}
                      </strong>
                      <span>Average</span>
                    </div>

                    <div>
                      <strong>{person.follower_count}</strong>
                      <span>Followers</span>
                    </div>
                  </div>

                  <div className="people-card-actions">
                    <Link
                      to={`/users/${encodeURIComponent(person.username)}`}
                      className="people-profile-link"
                    >
                      View profile
                    </Link>

                    {isLoggedIn && !isOwnProfile ? (
                      <button
                        type="button"
                        className={`people-follow-button ${
                          isFollowing ? "following" : ""
                        }`}
                        onClick={() => toggleFollow(person)}
                        disabled={isFollowLoading}
                      >
                        {isFollowLoading
                          ? "Please wait..."
                          : isFollowing
                            ? "Following"
                            : "Follow"}
                      </button>
                    ) : !isLoggedIn ? (
                      <Link
                        to="/login"
                        className="people-follow-button"
                      >
                        Log in to follow
                      </Link>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}

export default People;
