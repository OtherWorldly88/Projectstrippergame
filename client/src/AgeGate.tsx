export default function AgeGate({ onEnter }: { onEnter: () => void }) {
  return (
    <div className="center">
      <div className="panel narrow">
        <h1>Adults only</h1>
        <p>This site contains sexually explicit images of adults. You must be 18 or older (or the age of majority where you live) to enter.</p>
        <div className="row">
          <button className="primary" onClick={onEnter}>I am 18 or older, enter</button>
          <a className="button" href="https://www.google.com">Leave</a>
        </div>
      </div>
    </div>
  );
}
