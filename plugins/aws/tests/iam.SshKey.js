// A case: a user's SSH public key, for CodeCommit, made inactive by the update. The key's private half was never kept.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
const user = aws.iam.User("coder", { forceDestroy: true, tags })
aws.iam.SshKey("coder", { username: user.name, publicKey: "ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQDOfWcHdGyBnnPCrCYV2M+Tk2IH0AqFKZXYCSTIepxxxGLGJDERqc+1cO2BsWFd4fS3fmQUHaYLAGOGE11XCRAs6lHcueeefGGtq8YDJHJwotb4obchJttsxsbtCSmEE6So/TwmbWJlHNZT9x13t09cxZrNE0qp7QPOXWdRYJOeq3GuqaqAvYUkRjFnUsjuPDabM7UTRXL36DRzOOn+dJ+OiEJ1P43jqgnFEWqPMZEp6U57teljCdK1jA4i9LdhEtW1x2GW5nGHlgxK3c8VBZFflOY467cCLAW9KJkIe4IRAlVx88XPl/0OLfuN95hzZpUFTgVhW1+CPCQYNcB2MBvD thermite-test" })

return {}
