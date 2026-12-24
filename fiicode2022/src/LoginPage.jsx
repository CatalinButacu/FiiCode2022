import './Login.css'

function prototype(event) {
    event.preventDefault();
    alert('Prototype: no account is created and nothing is sent.');
}

function LoginPage(){
    return(    
        <div className='login-body'>
            <div className="main-log">  	
                <input type="checkbox" id="chk" aria-hidden="true"/>
                    <div className="signup">
                        <form onSubmit={prototype}>
                            <label htmlFor="chk" aria-hidden="true">Sign up</label>
                            <input type="text" name="txt" placeholder="User name" required/>
                            <input type="email" name="email" placeholder="Email" required/>
                            <input type="password" name="pswd" placeholder="Password" required/>
                            <button>Sign up</button>
                        </form>
                    </div>

                    <div className="login">
                        <form onSubmit={prototype}>
                            <label htmlFor="chk" aria-hidden="true">Login</label>
                            <input type="email" name="email" placeholder="Email" required/>
                            <input type="password" name="pswd" placeholder="Password" required/>
                            <button>Login</button>
                        </form>
                    </div>
            </div>
        </div>
    )
}

export default LoginPage;