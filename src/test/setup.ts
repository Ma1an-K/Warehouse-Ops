import '@testing-library/jest-dom'

// jsdom has no layout, so scrollTo is unimplemented and logs on every call.
// The app scrolls to the top when it swaps full-page views; stub it out.
window.scrollTo = () => {}
