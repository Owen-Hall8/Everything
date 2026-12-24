import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

const API_URL = "http://127.0.0.1:8000";

function ComparisonSection({ title, description, items, emptyMessage }) {
  return (
    <section className="comparison-section">
      <div className="comparison-section-heading">
        <h2>{title}</h2>
        <p>{description}</p>
      </div>

      {items.length === 0 ? (
        <p className="comparison-empty">{emptyMessage}</p>
      ) : (
        <div className="comparison-item-list">
          {items.map((item) => (
            <article className="comparison-item" key={item.item_id}>
              <div className="comparison-item-info">
                <span>{item.category}</span>
                <Link to={`/items/${item.item_id}`}>
                  {item.item_title}
                </Link>
              </div>

              <div className="comparison-scores">
                <strong>{item.my_score.toFixed(1)}</strong>
                <span className="comparison-difference">
                  {item.difference === 0
                    ? "Exact match"
                    : `${item.difference.toFixed(1)} apart`}
                </span>
                <strong>{item.their_score.toFixed(1)}</strong>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function Compare() {
  const { username } = useParams();
  const { user, token } = useAuth();

  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadComparison() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(
          `${API_URL}/users/${encodeURIComponent(username)}/compare`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(
            data.detail || "Unable to compare these profiles."
          );
        }

        setComparison(data);
      } catch (err) {
        setError(err.message || "Something went wrong.");
      } finally {
        setLoading(false);
      }
    }

    if (token && username) {
      loadComparison();
    }
  }, [username, token]);

  if (loading) {
    return (
      <main className="comparison-page">
        <p className="comparison-message">Comparing your tastes...</p>
      </main>
    );
  }

  if (error) {
    return (
      <main className="comparison-page">
        <Link to="/" className="back-link">
          ← Back home
        </Link>
        <p className="comparison-error">{error}</p>
      </main>
    );
  }

  const { compared_user, stats } = comparison;

  return (
    <main className="comparison-page">
      <Link
        to={`/users/${encodeURIComponent(compared_user.username)}`}
        className="back-link"
      >
        ← Back to {compared_user.username}'s profile
      </Link>

      <header className="comparison-header">
        <p className="catalog-eyebrow">THE TASTE TEST</p>
        <h1>How alike are your tastes?</h1>
        <p>
          Comparing {user.username} and {compared_user.username}
        </p>
      </header>

      {stats.shared_count === 0 ? (
        <section className="comparison-no-data">
          <h2>No shared ratings yet.</h2>
          <p>
            You and {compared_user.username} haven't rated any of
            the same items. Once you do, your comparison will
            appear here.
          </p>
          <Link to="/explore" className="primary-button">
            Explore items
          </Link>
        </section>
      ) : (
        <>
          <section className="compatibility-card">
            <span className="compatibility-label">
              TASTE COMPATIBILITY
            </span>

            <strong className="compatibility-score">
              {stats.compatibility}%
            </strong>

            <p>
              Based on {stats.shared_count} shared{" "}
              {stats.shared_count === 1 ? "rating" : "ratings"}.
            </p>

            <div className="compatibility-bar">
              <div
                className="compatibility-fill"
                style={{ width: `${stats.compatibility}%` }}
              />
            </div>
          </section>

          <section className="comparison-stats">
            <div className="comparison-stat">
              <strong>{stats.shared_count}</strong>
              <span>Shared ratings</span>
            </div>

            <div className="comparison-stat">
              <strong>{stats.agreements_count}</strong>
              <span>Close agreements</span>
            </div>

            <div className="comparison-stat">
              <strong>{stats.disagreements_count}</strong>
              <span>Big disagreements</span>
            </div>

            <div className="comparison-stat">
              <strong>{stats.shared_favorites_count}</strong>
              <span>Shared favorites</span>
            </div>
          </section>

          <section className="comparison-averages">
            <div>
              <span>{user.username}'s average</span>
              <strong>{stats.my_average.toFixed(1)}</strong>
            </div>

            <div>
              <span>{compared_user.username}'s average</span>
              <strong>{stats.their_average.toFixed(1)}</strong>
            </div>

            <div>
              <span>Average score difference</span>
              <strong>{stats.average_difference.toFixed(1)}</strong>
            </div>
          </section>

          <ComparisonSection
            title="Your biggest agreements"
            description="Items where your scores are closest."
            items={comparison.agreements}
            emptyMessage="No close agreements yet."
          />

          <ComparisonSection
            title="Your biggest disagreements"
            description="Items where your opinions differ most."
            items={comparison.disagreements}
            emptyMessage="No major disagreements yet."
          />

          <ComparisonSection
            title="Shared favorites"
            description="Items you both rated 8 or higher."
            items={comparison.shared_favorites}
            emptyMessage="You don't have any shared favorites yet."
          />

          <ComparisonSection
            title="All shared ratings"
            description="Every item both of you have rated."
            items={comparison.all_comparisons}
            emptyMessage="No shared ratings."
          />
        </>
      )}
    </main>
  );
}

export default Compare;