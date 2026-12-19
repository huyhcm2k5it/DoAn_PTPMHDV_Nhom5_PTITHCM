"""Shared confidence rule for validation and the FSM."""

import numpy as np
from scipy.sparse import issparse


def classify(classifier, features):
    """Return the top label and its lead over the runner-up, in model-specific units."""
    if hasattr(classifier, "decision_function"):
        scores = classifier.decision_function(features)
    else:
        scores = classifier.predict_proba(features)
    if not np.isfinite(scores).all():
        raise ValueError("Non-finite intent scores")
    order = np.argsort(-scores, axis=1, kind="stable")
    top, second = order[:, 0], order[:, 1]
    rows = np.arange(len(scores))
    margins = scores[rows, top] - scores[rows, second]
    if issparse(features):
        # An intercept alone must never authorize an action.
        margins[np.asarray(features.getnnz(axis=1)).ravel() == 0] = 0.0
    return classifier.classes_[top], margins
