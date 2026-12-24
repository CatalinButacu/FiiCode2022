function Overview() {
  return (
    <main className="overview">
      <p className="tag">Unfinished contest prototype</p>
      <h1>Town hall platform</h1>
      <p>
        FiiCode 2022, Web and Mobile round. Team: Paul and Catalin. The task was a
        platform where citizens report problems to their town hall and vote on them.
      </p>
      <h2>Demo, rebuilt in 2026</h2>
      <p>
        <a href="./demo.html">Try the town hall demo</a>: report, vote, comment and change the status.
        It was written after the contest. Data stays in your browser.
      </p>
      <h2>What was built in 2022</h2>
      <ul>
        <li><a href="./login.html">Sign up and sign in screen</a></li>
        <li><a href="./admin.html">Admin menu bar</a></li>
      </ul>
      <p>The contest version had no server, accounts, posts or votes.</p>
      <p><a href="https://github.com/CatalinButacu/FiiCode2022">Source code and contest brief</a></p>
    </main>
  );
}

export default Overview;
